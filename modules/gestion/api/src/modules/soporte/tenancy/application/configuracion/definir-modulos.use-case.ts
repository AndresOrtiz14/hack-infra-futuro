import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { moduloDelCatalogo, planAlcanza, traducirClavesModulo } from '@shared/domain/catalogo-modulos';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { PreparacionFiscalPort } from '../../domain/ports/preparacion-fiscal.port';
import { TenantNoEncontradoException, ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';
import { exigirQueFiscalEsteListo } from './encendido-de-fiscal';
import { TraspasosDelLocalPort } from '../ports/traspasos-del-local.port';
import { exigirQueNoHayaTraspasosEnCamino } from './apagado-de-traspasos';

export interface DefinirModulosInput {
  tenantId: string;
  /** Las claves que quedan encendidas. Lo que no venga, se apaga. */
  claves: string[];
}

/**
 * Enciende exactamente los módulos que el negocio eligió.
 *
 * El TECHO DEL PLAN se aplica acá y no en el dominio porque es política
 * comercial: el agregado de configuración no sabe nada de planes. Lo que el
 * plan no incluye se descarta en silencio en vez de rechazar todo el cambio —
 * la pantalla ya lo muestra apagado y sin poder tocarse, así que si llega es
 * porque alguien armó la petición a mano.
 *
 * Las dependencias y los módulos que no se pueden apagar los resuelve el
 * agregado (`definirModulosActivos`), que es donde vive esa regla.
 *
 * Encender `fiscal` exige tener con qué emitir: ver `exigirQueFiscalEsteListo`.
 * Apagar `traspasos` exige que no haya nada en camino: ver
 * `exigirQueNoHayaTraspasosEnCamino`.
 */
export class DefinirModulosUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly tenants: TenantRepository,
    private readonly preparacionFiscal: PreparacionFiscalPort,
    /** Opcional como en el cierre del local: sin él no se miran los traspasos en camino. */
    private readonly traspasos?: TraspasosDelLocalPort,
  ) {}

  async execute(input: DefinirModulosInput): Promise<void> {
    const id = UniqueEntityId.desde(input.tenantId);
    const tenant = await this.tenants.buscarPorId(id);
    if (tenant === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    const configuracion = await this.configuraciones.buscarPorTenantId(id);
    if (configuracion === null) {
      throw new ConfiguracionTenantNoEncontradaException(input.tenantId);
    }
    const plan = tenant.plan.codigo;
    // Las claves de antes del 24-10-2026 (un front viejo abierto) se traducen
    // ANTES del techo del plan: si no, el filtro las tomaba por desconocidas.
    const permitidas = traducirClavesModulo(input.claves).filter((clave) => {
      const modulo = moduloDelCatalogo(clave);
      return modulo !== null && planAlcanza(plan, modulo.planMinimo);
    });
    const fiscalEncendido = configuracion.tieneModulo('fiscal');
    const traspasosEncendido = configuracion.tieneModulo('traspasos');
    configuracion.definirModulosActivos(permitidas);
    await exigirQueFiscalEsteListo(fiscalEncendido, configuracion, input.tenantId, this.preparacionFiscal);
    await exigirQueNoHayaTraspasosEnCamino(traspasosEncendido, configuracion, this.traspasos);
    await this.configuraciones.guardar(configuracion);
  }
}
