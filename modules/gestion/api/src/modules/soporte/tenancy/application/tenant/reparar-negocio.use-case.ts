import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { DomainEvent } from '@shared/domain/domain-event';
import { TenantCreado } from '../../domain/events/tenant-creado.event';
import { SucursalAbierta } from '../../domain/events/sucursal-abierta.event';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { SucursalRepository } from '../../domain/repositories/sucursal.repository';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';

export interface RepararNegocioInput {
  tenantId: string;
}

export interface RepararNegocioOutput {
  /** Los nombres de los eventos de siembra que se volvieron a emitir. */
  eventos: string[];
  /** Cuántos locales activos recibieron su `sucursal.abierta`. */
  locales: number;
}

/**
 * RESCATAR UN NEGOCIO QUE NACIÓ A MEDIAS (auditoría 24-08).
 *
 * Hasta el arreglo de P6, `tenant.creado` y `sucursal.abierta` solo viajaban
 * por el camino rápido: si ese publish fallaba, el negocio quedaba existiendo
 * sin cuentas, sin categorías de gasto, sin Consumidor Final, o con un local
 * sin caja y sin fichas de stock — y ningún reintento, porque el evento nunca
 * se escribió. Este caso de uso vuelve a emitir los eventos de siembra de un
 * negocio dado para completar lo que faltó.
 *
 * QUIÉN DECIDE QUÉ SE RE-SIEMBRA: CADA HANDLER, PIEZA POR PIEZA.
 *
 * Este caso de uso no sabe qué le falta al negocio —esa pregunta se contesta
 * en tesorería, en identidad, en compras— así que no la contesta: re-emite los
 * dos eventos de siembra y cada handler mira LO SUYO y decide. Reparar es
 * quirúrgico porque cada handler lo es, no porque acá haya una lista.
 *
 * Lo que mira cada uno, que es lo que hace segura la repetición (verificado
 * uno por uno el 25-08, y corregido en dos donde la verificación se había
 * hecho contra un negocio recién nacido y no contra uno personalizado):
 *
 * - tesorería `on-tenant-creado` / `on-sucursal-abierta`
 *   (`SembrarCuentasPorDefectoUseCase`): mira si en ese alcance HUBO ALGUNA
 *   VEZ una cuenta de tipo caja, activas y desactivadas. Antes miraba solo las
 *   activas, y entonces reparar sobre un local cuya Caja el dueño había
 *   apagado le fabricaba una nueva y le revertía el ruteo de medios que había
 *   configurado a mano. Tampoco pisa un medio de pago que ya tenga destino
 *   decidido en ese alcance.
 * - identidad `on-tenant-creado`: mira si el negocio TIENE ALGÚN USUARIO
 *   ADMINISTRADOR, no si existe uno llamado `admin`. Antes preguntaba por el
 *   nombre, así que a un dueño que había renombrado su usuario le aparecía un
 *   segundo administrador con la clave por defecto de la plataforma.
 * - inventario `on-sucursal-abierta`: atrapa `StockYaAbiertoException` ficha
 *   por ficha y sigue con la siguiente.
 * - clientes `on-tenant-creado`: `SembrarConsumidorFinalUseCase` es "a lo más
 *   uno por tenant" (RN-07).
 * - compras `on-tenant-creado-sembrar-categorias`: se salta cada categoría
 *   cuyo nombre ya existe. Renombrar una y reparar sí devuelve la del kit con
 *   el nombre viejo: es la pieza que queda por afinar, y no rompe nada (una
 *   categoría de gasto de más se apaga; un administrador de más, no).
 *
 * LO QUE ESTE BOTÓN NO PUEDE ARREGLAR: un negocio SIN NINGÚN LOCAL. La siembra
 * de tesorería necesita la casa matriz para abrirle la caja, y si no hay local
 * el handler lanza a propósito (ver su docstring) para que el buzón reintente
 * y termine avisando. Reparar ahí es abrir el local que falta, no re-emitir.
 *
 * Los eventos van por los DOS caminos, igual que en la operación normal: por
 * el buzón (durable: si un handler falla, el poller lo reintenta y, si no hay
 * arreglo, lo fracasa y avisa) y por el camino rápido (para que el botón
 * repare al instante y no un minuto después).
 */
export class RepararNegocioUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly sucursales: SucursalRepository,
    /** El camino rápido (bus en proceso). */
    private readonly publisher: EventPublisher,
    /** El buzón (escribe la fila en `outbox_events`). */
    private readonly buzon: EventPublisher,
  ) {}

  async execute(input: RepararNegocioInput): Promise<RepararNegocioOutput> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
    if (tenant == null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }

    // Los mismos eventos que el alta, reconstruidos desde lo que quedó
    // guardado. `trialHasta` puede ser null si el negocio ya contrató; los
    // handlers de siembra no lo miran, así que se rellena con ahora.
    const deTenant: DomainEvent[] = [
      new TenantCreado(
        tenant.id.toString(),
        tenant.nombre,
        tenant.subdominio.valor,
        tenant.rubro.codigo,
        tenant.trialHasta ?? new Date(),
      ),
    ];
    // TODOS los locales activos, casa matriz incluida: su siembra normal cuelga
    // de `tenant.creado`, pero si justo ella quedó a medias, el sembrado de
    // `sucursal.abierta` es idempotente y la completa igual (el docstring de
    // tesorería `on-sucursal-abierta.handler` lo promete explícitamente).
    const activas = await this.sucursales.listarActivas();
    const deSucursales = activas.map(
      (s) => new SucursalAbierta(s.id.toString(), s.nombre, s.esCasaMatriz),
    );

    // Primero el buzón (durabilidad: pase lo que pase con el camino rápido, la
    // siembra queda agendada), después el camino rápido (inmediatez). El buzón
    // agrupa por agregado porque la fila lleva el `aggregateId` del primero.
    await this.buzon.publish(deTenant);
    for (const evento of deSucursales) {
      await this.buzon.publish([evento]);
    }
    await this.publisher.publish([...deTenant, ...deSucursales]);

    return {
      eventos: [...deTenant, ...deSucursales].map((e) => e.eventName),
      locales: deSucursales.length,
    };
  }
}
