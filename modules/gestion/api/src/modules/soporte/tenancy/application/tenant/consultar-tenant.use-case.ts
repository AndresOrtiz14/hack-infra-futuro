import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';

export interface ConsultarTenantInput {
  id: string;
}

export interface TenantDTO {
  id: string;
  nombre: string;
  subdominio: string;
  rubro: string;
  plan: string;
  estado: string;
  trialHasta: Date | null;
  dominioPrincipal: string;
}

export class ConsultarTenantUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(input: ConsultarTenantInput): Promise<TenantDTO | null> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.id));
    if (tenant == null) {
      return null;
    }
    return {
      id: tenant.id.toString(),
      nombre: tenant.nombre,
      subdominio: tenant.subdominio.valor,
      rubro: tenant.rubro.codigo,
      plan: tenant.plan.codigo,
      estado: tenant.estado.codigo,
      trialHasta: tenant.trialHasta,
      dominioPrincipal: tenant.dominioPrincipal.hostname,
    };
  }
}
