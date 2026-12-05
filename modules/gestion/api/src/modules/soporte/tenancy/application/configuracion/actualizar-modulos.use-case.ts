import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ModulosTenant } from '../../domain/entities/configuracion-tenant.entity';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { PreparacionFiscalPort } from '../../domain/ports/preparacion-fiscal.port';
import { ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';
import { exigirQueFiscalEsteListo } from './encendido-de-fiscal';
import { TraspasosDelLocalPort } from '../ports/traspasos-del-local.port';
import { exigirQueNoHayaTraspasosEnCamino } from './apagado-de-traspasos';

export interface ActualizarModulosInput {
  tenantId: string;
  cambios: Partial<ModulosTenant>;
}

/**
 * Los flags históricos (`emiteConSii` y compañía). Es el otro camino por el que
 * se enciende `fiscal`, así que exige lo mismo que `DefinirModulosUseCase`.
 * Hoy ningún flag apaga Traspasos (apagar `stockActivo` no lo apaga: Traspasos
 * lo vuelve a encender por dependencia), pero se pregunta igual por si mañana
 * uno lo hace: es el mismo resultado real que mira `DefinirModulosUseCase`.
 */
export class ActualizarModulosUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly preparacionFiscal: PreparacionFiscalPort,
    private readonly traspasos?: TraspasosDelLocalPort,
  ) {}

  async execute(input: ActualizarModulosInput): Promise<void> {
    const configuracion = await this.configuraciones.buscarPorTenantId(UniqueEntityId.desde(input.tenantId));
    if (configuracion == null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    const fiscalEncendido = configuracion.tieneModulo('fiscal');
    const traspasosEncendido = configuracion.tieneModulo('traspasos');
    configuracion.actualizarModulos(input.cambios);
    await exigirQueFiscalEsteListo(fiscalEncendido, configuracion, input.tenantId, this.preparacionFiscal);
    await exigirQueNoHayaTraspasosEnCamino(traspasosEncendido, configuracion, this.traspasos);
    await this.configuraciones.guardar(configuracion);
  }
}
