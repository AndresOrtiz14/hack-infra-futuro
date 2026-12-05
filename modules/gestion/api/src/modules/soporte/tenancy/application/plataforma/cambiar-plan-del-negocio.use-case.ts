import { Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { CodigoPlan } from '../../domain/value-objects/plan.vo';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { planEnVenta } from '../plan/precios-por-plan';

export interface CambiarPlanDelNegocioInput {
  tenantId: string;
  plan: string;
}

export interface CambiarPlanDelNegocioOutput {
  plan: CodigoPlan;
  estado: CodigoEstadoTenant;
}

/**
 * CAMBIARLE EL PLAN A UN NEGOCIO desde la consola (O4-RF7).
 *
 * No toca el estado ni las fechas: para dejarlo pagando se registra un pago.
 * Los módulos siguen al plan nuevo, igual que al cambiar de plan en la prueba.
 */
export class CambiarPlanDelNegocioUseCase {
  private readonly logger = new Logger(CambiarPlanDelNegocioUseCase.name);

  constructor(
    private readonly tenants: TenantRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
  ) {}

  async execute(input: CambiarPlanDelNegocioInput): Promise<CambiarPlanDelNegocioOutput> {
    // Solo a un plan en venta: un negocio en Pro se puede pasar a Pyme, no al revés.
    const plan = planEnVenta(input.plan);
    const id = UniqueEntityId.desde(input.tenantId);
    // Un objeto y no un `let`: el valor se asigna adentro del callback.
    const antes: { plan: string | null } = { plan: null };
    const resultado = await this.tenants.modificarPlanConBloqueo(id, (tenant) => {
      antes.plan = tenant.plan.codigo;
      return tenant.cambiarPlan(plan);
    });
    if (resultado === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    if (resultado.cambiado) {
      try {
        const configuracion = await this.configuraciones.buscarPorTenantId(id);
        if (configuracion !== null) {
          configuracion.ajustarModulosAlPlan(plan.codigo, antes.plan ?? plan.codigo);
          await this.configuraciones.guardar(configuracion);
        }
      } catch (error) {
        this.logger.error(
          `El negocio ${input.tenantId} quedó en el plan ${plan.codigo}, pero no pudimos ajustar sus módulos`,
          error instanceof Error ? error.message : error,
        );
      }
    }
    return { plan: resultado.tenant.plan.codigo, estado: resultado.tenant.estado.codigo };
  }
}
