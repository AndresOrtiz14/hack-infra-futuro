import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantNoEncontradoException, SoloEnPruebaException } from '../../tenancy.exceptions';
import { planEnVenta } from './precios-por-plan';

/**
 * CAMBIAR DE PLAN MIENTRAS SE ESTÁ PROBANDO.
 *
 * El plan decide qué módulos vienen encendidos. El que se registró en Inicio y
 * después quiere ver cómo funciona el fiado se encontraba con que la única
 * salida era escribirnos y esperar. En una prueba de catorce días, esperar un
 * día por un correo es perder un catorce por ciento de la prueba, y muchos no
 * escriben: se van.
 *
 * SOLO DURANTE LA PRUEBA, y eso no es una limitación técnica sino la única
 * versión honesta de esto. Mientras prueba no se le está cobrando nada, así que
 * moverse entre planes es gratis para los dos. Ya contratado, cambiar de plan
 * cambia lo que paga, y eso no puede pasar por apretar un botón sin que medie
 * una conversación: ni subirle el cobro sin avisar, ni bajárselo dejándolo con
 * módulos apagados de un día para otro.
 *
 * NO SACA DE LA PRUEBA. `activarPlan` existe para contratar de verdad y termina
 * el trial; acá el negocio sigue probando, con los días que le quedaban.
 */
export interface CambiarPlanEnPruebaInput {
  tenantId: string;
  /** Código de plan en venta: 'inicio' o 'pyme'. Pro ya no se ofrece. */
  plan: string;
}

export class CambiarPlanEnPruebaUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {}

  async execute(input: CambiarPlanEnPruebaInput): Promise<{ plan: string }> {
    // Primero lo que vino: un plan que ya no se vende no se prueba, esté como
    // esté el negocio.
    const plan = planEnVenta(input.plan);
    const id = UniqueEntityId.desde(input.tenantId);
    const tenant = await this.tenants.buscarPorId(id);
    if (tenant === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    if (!tenant.estaEnPrueba()) {
      throw new SoloEnPruebaException();
    }

    const planAnterior = tenant.plan.codigo;
    tenant.cambiarPlanDePrueba(plan);
    await this.tenants.guardar(tenant);

    // LOS MÓDULOS TIENEN QUE SEGUIR AL PLAN. Sin esto, el que se cambia a Pyme
    // ve el precio nuevo y las pantallas de siempre: el cambio no se nota en
    // ninguna parte, que es lo mismo que no haber cambiado nada.
    const configuracion = await this.configuraciones.buscarPorTenantId(id);
    if (configuracion !== null) {
      configuracion.ajustarModulosAlPlan(plan.codigo, planAnterior);
      await this.configuraciones.guardar(configuracion);
    }

    return { plan: plan.codigo };
  }
}
