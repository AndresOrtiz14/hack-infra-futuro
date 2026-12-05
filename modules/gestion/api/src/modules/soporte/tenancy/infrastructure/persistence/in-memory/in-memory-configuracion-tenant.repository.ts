import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenant } from '../../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../../domain/repositories/configuracion-tenant.repository';

/** Implementación en memoria de `ConfiguracionTenantRepository` (una por tenant). */
export class InMemoryConfiguracionTenantRepository
  extends InMemoryRepository<ConfiguracionTenant>
  implements ConfiguracionTenantRepository
{
  async buscarPorTenantId(tenantId: UniqueEntityId): Promise<ConfiguracionTenant | null> {
    return this.todos().find((c) => c.tenantId.equals(tenantId)) ?? null;
  }
}
