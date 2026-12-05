import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { SucursalRepository } from '../../domain/repositories/sucursal.repository';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import {
  SucursalNoEncontradaException,
  TenantNoEncontradoException,
  LimiteDePlanAlcanzadoException,
  SucursalConCajaAbiertaException,
  SucursalConPlataEnCajaException,
  SucursalConPersonasAsignadasException,
  SucursalConStockException,
  SucursalConTraspasosEnCaminoException,
} from '../../tenancy.exceptions';
import { TraspasosDelLocalPort } from '../ports/traspasos-del-local.port';
import { StockDelLocalPort } from '../ports/stock-del-local.port';
import { TurnoDeCajaDelLocalPort } from '../ports/turno-de-caja-del-local.port';
import { PersonasDelLocalPort } from '../ports/personas-del-local.port';
import { PlataDelLocalPort } from '../ports/plata-del-local.port';
import { limitesDe } from './limites-por-plan';
import { nombreDelPlan } from '../plan/precios-por-plan';

export interface CambiarEstadoSucursalInput {
  tenantId: string;
  id: string;
  abrir: boolean;
  /** Ya se le avisó que quedaba mercadería y dijo que lo cierra igual. */
  aunConStock?: boolean;
  /** Ya se le avisó que quedaba plata en su caja y dijo que lo cierra igual. */
  aunConPlata?: boolean;
  ahora?: Date;
}

/**
 * Cierra o reabre un local.
 *
 * Reabrir cuenta contra el tope del plan igual que abrir uno nuevo: si no,
 * bastaría con cerrar y reabrir para tener más locales de los contratados.
 *
 * CERRAR CON LA CAJA ABIERTA NO SE PUEDE. Antes cerrar no preguntaba nada: el
 * turno quedaba abierto con la plata adentro, el equipo parado ahí seguía
 * vendiendo y el dueño dejaba de ver esas ventas y esa caja. Primero se cierra
 * el turno, contando el cajón, y después el local.
 *
 * CON MERCADERÍA ADENTRO, SE PREGUNTA (ver `SucursalConStockException`). Y
 * CON PLATA EN SU CAJA, también (ver `SucursalConPlataEnCajaException`).
 *
 * TAMPOCO CON PERSONAS ASIGNADAS. Quien trabaja en ese local quedaba atado a
 * un local cerrado: no podía vender ni abrir caja y no sabía por qué. Primero
 * se la cambia de local en Usuarios.
 *
 * NI CON TRASPASOS EN CAMINO hacia el local o desde él: se reciben o se
 * anulan primero (el mensaje los nombra).
 */
export class CambiarEstadoSucursalUseCase {
  constructor(
    private readonly sucursales: SucursalRepository,
    private readonly tenants: TenantRepository,
    private readonly turnoDeCaja: TurnoDeCajaDelLocalPort,
    /** Opcional para los tests que no hablan de personas: sin él no se revisa. */
    private readonly personas?: PersonasDelLocalPort,
    /** Opcional por lo mismo: sin él no se pregunta por la mercadería. */
    private readonly stock?: StockDelLocalPort,
    /** Opcional por lo mismo: sin él no se miran los traspasos en camino. */
    private readonly traspasos?: TraspasosDelLocalPort,
    /**
     * Camino rápido del evento de reapertura (el repositorio ya lo dejó en el
     * buzón, en el mismo commit que la fila). Opcional para los tests de antes.
     */
    private readonly publisher?: EventPublisher,
    /** Opcional por lo mismo: sin él no se pregunta por la plata de la caja. */
    private readonly plata?: PlataDelLocalPort,
  ) {}

  async execute(input: CambiarEstadoSucursalInput): Promise<void> {
    const sucursal = await this.sucursales.buscarPorId(UniqueEntityId.desde(input.id));
    if (sucursal == null) {
      throw new SucursalNoEncontradaException(input.id);
    }

    if (input.abrir) {
      const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
      if (tenant == null) {
        throw new TenantNoEncontradoException(input.tenantId);
      }
      const tope = limitesDe(tenant.plan.codigo, tenant.adicionalesEl(input.ahora ?? new Date())).sucursales;
      if ((await this.sucursales.contarActivas()) >= tope) {
        throw new LimiteDePlanAlcanzadoException(
          tope === 1 ? 'local' : 'locales',
          tope,
          nombreDelPlan(tenant.plan.codigo),
        );
      }
      sucursal.reactivar();
    } else {
      const caja = await this.turnoDeCaja.cajaConTurnoAbierto(input.id);
      if (caja !== null) {
        throw new SucursalConCajaAbiertaException(caja);
      }
      const asignadas = (await this.personas?.asignadas(input.id)) ?? [];
      if (asignadas.length > 0) {
        throw new SucursalConPersonasAsignadasException(asignadas);
      }
      // NI CON MERCADERÍA EN CAMINO (19-10-2026), hacia el local o desde él:
      // un destino cerrado no la puede recibir y un origen cerrado no tiene
      // a dónde devolverla si se anula. Primero se recibe o se anula.
      const enCamino = (await this.traspasos?.enCamino(input.id)) ?? [];
      if (enCamino.length > 0) {
        throw new SucursalConTraspasosEnCaminoException(enCamino);
      }
      // CON MERCADERÍA ADENTRO SE PREGUNTA (19-10-2026): no se prohíbe, porque
      // puede ser un local que se cierra para siempre, pero no puede pasar sin
      // que el dueño lo sepa. La segunda vez viene con `aunConStock`.
      if (this.stock !== undefined && input.aunConStock !== true) {
        const queda = await this.stock.queQueda(input.id);
        if (queda.productos > 0) {
          throw new SucursalConStockException(queda.productos, queda.alCosto);
        }
      }
      // CON PLATA EN SU CAJA TAMBIÉN SE PREGUNTA (24-10-2026), y se le dice
      // cómo sacarla. La segunda vez viene con `aunConPlata`.
      if (this.plata !== undefined && input.aunConPlata !== true) {
        const plata = await this.plata.queQueda(input.id);
        if (plata.total > 0) {
          throw new SucursalConPlataEnCajaException(plata.total, plata.cajas);
        }
      }
      sucursal.desactivar(); // el dominio impide cerrar la casa matriz
    }

    await this.sucursales.guardar(sucursal);
    // AL REABRIR, LAS FICHAS QUE FALTAN (24-10-2026): inventario le abre la
    // ficha en 0 a lo que se creó mientras el local estuvo cerrado. El buzón
    // redespacha lo mismo si esto falla (el manejador es idempotente).
    await this.publisher?.publish(sucursal.pullDomainEvents());
  }
}
