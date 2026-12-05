import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ColorHex } from '../../domain/value-objects/color-hex.vo';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';

export interface ActualizarColoresInput {
  tenantId: string;
  /** Colores en formato hex '#RRGGBB'. */
  primario: string;
  secundario: string;
}

export class ActualizarColoresUseCase {
  constructor(private readonly configuraciones: ConfiguracionTenantRepository) {}

  async execute(input: ActualizarColoresInput): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(UniqueEntityId.desde(input.tenantId));
    if (configuracion == null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    configuracion.actualizarColores(ColorHex.crear(input.primario), ColorHex.crear(input.secundario));
    await this.configuraciones.guardar(configuracion);
  }
}
