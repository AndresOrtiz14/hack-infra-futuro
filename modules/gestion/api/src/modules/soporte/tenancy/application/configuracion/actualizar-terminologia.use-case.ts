import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Terminologia } from '../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';

export interface ActualizarTerminologiaInput {
  tenantId: string;
  cambios: Partial<Terminologia>;
}

export class ActualizarTerminologiaUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: ActualizarTerminologiaInput): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(UniqueEntityId.desde(input.tenantId));
    if (configuracion == null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.actualizarTerminologia(input.cambios);
    await this.configuraciones.guardar(configuracion);
  }
}
