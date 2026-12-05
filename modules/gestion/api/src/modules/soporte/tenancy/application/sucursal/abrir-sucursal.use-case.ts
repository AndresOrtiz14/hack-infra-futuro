import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { Sucursal } from '../../domain/entities/sucursal.entity';
import { SucursalRepository } from '../../domain/repositories/sucursal.repository';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { TenantNoEncontradoException, LimiteDePlanAlcanzadoException } from '../../tenancy.exceptions';
import { limitesDe } from './limites-por-plan';
import { nombreDelPlan } from '../plan/precios-por-plan';

export interface AbrirSucursalInput {
  tenantId: string;
  nombre: string;
  codigoSii?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ahora?: Date;
}

/**
 * Abre un local nuevo, respetando el tope del plan contratado.
 *
 * El tope se comprueba acá y no en el dominio porque es política comercial: el
 * dominio de una sucursal no sabe nada de planes ni de precios.
 */
export class AbrirSucursalUseCase {
  constructor(
    private readonly sucursales: SucursalRepository,
    private readonly tenants: TenantRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AbrirSucursalInput): Promise<{ id: string }> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
    if (tenant == null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }

    const tope = limitesDe(tenant.plan.codigo, tenant.adicionalesEl(input.ahora ?? new Date())).sucursales;
    const abiertas = await this.sucursales.contarActivas();
    if (abiertas >= tope) {
      throw new LimiteDePlanAlcanzadoException(
        tope === 1 ? 'local' : 'locales',
        tope,
        nombreDelPlan(tenant.plan.codigo),
      );
    }

    const sucursal = Sucursal.crear({
      nombre: input.nombre,
      codigoSii: input.codigoSii,
      direccion: input.direccion,
      comuna: input.comuna,
    });
    // El evento se registra EN el agregado antes de guardar: así el repositorio
    // lo encola en el buzón dentro del mismo commit que la fila (P6, auditoría
    // 24-08). Antes se armaba a mano acá abajo y solo viajaba por el camino
    // rápido: si ese publish fallaba, el local quedaba sin caja y sin fichas de
    // stock, y nada lo reintentaba porque el evento no existía en ninguna parte.
    sucursal.registrarApertura();
    await this.sucursales.guardar(sucursal);
    // Camino rápido: tesorería le siembra la caja y inventario le abre la ficha
    // de stock en 0 a cada producto, al instante. El buzón redespacha lo mismo
    // si esto falla (los handlers son idempotentes).
    await this.publisher.publish(sucursal.pullDomainEvents());
    return { id: sucursal.id.toString() };
  }
}
