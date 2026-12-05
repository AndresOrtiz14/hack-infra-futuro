import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';

export interface SuspenderTenantInput {
  tenantId: string;
}

/**
 * Suspender un negocio. Es de la plataforma, no del negocio (O2-RN4).
 *
 * Con la fila tomada: el estado que se anota para volver al reactivar tiene
 * que ser el de ahora, no uno leído antes de un pago.
 */
export class SuspenderTenantUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(input: SuspenderTenantInput): Promise<{ estado: CodigoEstadoTenant }> {
    const resultado = await this.tenants.modificarPlanConBloqueo(UniqueEntityId.desde(input.tenantId), (tenant) => {
      tenant.suspender(); // lanza si ya estaba suspendido
      return true;
    });
    if (resultado === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    return { estado: resultado.tenant.estado.codigo };
  }
}
