import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { Adicionales } from '../../domain/value-objects/adicionales';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';

/**
 * LA CONSOLA DEJA AL NEGOCIO CON ESTOS ADICIONALES, sin cobrar nada: sirve para
 * el que paga por transferencia y para corregir. El que paga con tarjeta los
 * compra desde Mi plan.
 */
export class DefinirAdicionalesDelNegocioUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(input: { tenantId: string; adicionales: Adicionales }): Promise<Adicionales> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
    if (tenant === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    tenant.definirAdicionales(input.adicionales);
    await this.tenants.guardar(tenant);
    return tenant.adicionales;
  }
}
