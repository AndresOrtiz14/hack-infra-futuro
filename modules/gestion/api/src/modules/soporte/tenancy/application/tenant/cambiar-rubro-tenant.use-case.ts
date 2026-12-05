import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { TraspasosDelLocalPort } from '../ports/traspasos-del-local.port';
import { exigirQueNoHayaTraspasosEnCamino } from '../configuracion/apagado-de-traspasos';

export interface CambiarRubroTenantInput {
  tenantId: string;
  rubro: string;
}

/**
 * Cambia el rubro del tenant y reaplica el preset de terminología/módulos a su
 * configuración. Publica rubro.cambiado.
 *
 * CAMBIAR EL RUBRO TAMBIÉN APAGA TRASPASOS (hallazgo 4.2 del ciclo del 01-12).
 * Ningún rubro trae Traspasos encendido, así que reaplicar el preset (incluso
 * el mismo rubro) lo apaga. Pasa por el mismo control que la pantalla de
 * módulos: con un traspaso en camino responde 409 TRASPASOS_EN_CAMINO_AL_APAGAR
 * y no guarda nada, ni el rubro del tenant ni la configuración. Por eso el
 * preset se aplica y se controla ANTES de guardar el tenant.
 */
export class CambiarRubroTenantUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly publisher: EventPublisher,
    private readonly traspasos?: TraspasosDelLocalPort,
  ) {}

  async execute(input: CambiarRubroTenantInput): Promise<void> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(input.tenantId));
    if (tenant == null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    const rubro = Rubro.desdeCodigo(input.rubro);
    tenant.cambiarRubro(rubro);

    const configuracion = await this.configuraciones.buscarPorTenantId(tenant.id);
    if (configuracion != null) {
      const traspasosEncendido = configuracion.tieneModulo('traspasos');
      configuracion.aplicarPresetRubro(rubro, tenant.plan.codigo);
      await exigirQueNoHayaTraspasosEnCamino(traspasosEncendido, configuracion, this.traspasos);
    }

    await this.tenants.guardar(tenant);
    if (configuracion != null) {
      await this.configuraciones.guardar(configuracion);
    }
    await this.publisher.publish(tenant.pullDomainEvents());
  }
}
