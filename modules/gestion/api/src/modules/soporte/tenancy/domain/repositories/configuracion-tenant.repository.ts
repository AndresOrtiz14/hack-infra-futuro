import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConfiguracionTenant } from '../entities/configuracion-tenant.entity';

/** Puerto de persistencia de la configuración (exactamente 1 por tenant). */
export abstract class ConfiguracionTenantRepository {
  abstract guardar(configuracion: ConfiguracionTenant): Promise<void>;
  abstract buscarPorTenantId(tenantId: UniqueEntityId): Promise<ConfiguracionTenant | null>;
}
