import { Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { planEnVenta } from '../plan/precios-por-plan';

export interface ActivarPlanTenantInput {
  tenantId: string;
  /** Código de plan en venta: 'inicio' o 'pyme'. Pro ya no se ofrece. */
  plan: string;
}

/** Activa un plan pagado: saca al tenant del trial y lo deja activo. */
export class ActivarPlanTenantUseCase {
  private readonly logger = new Logger(ActivarPlanTenantUseCase.name);

  constructor(
    private readonly tenants: TenantRepository,
    /**
     * Para que los módulos sigan al plan, igual que al pagarlo (revisión del
     * 24-10-2026): activar Pyme desde la consola dejaba al negocio con el plan
     * nuevo y las pantallas del de antes. Opcional para los tests de antes.
     */
    private readonly configuraciones?: ConfiguracionTenantRepository,
  ) {}

  async execute(input: ActivarPlanTenantInput): Promise<void> {
    const plan = planEnVenta(input.plan);
    const id = UniqueEntityId.desde(input.tenantId);
    const tenant = await this.tenants.buscarPorId(id);
    if (tenant == null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    const planAnterior = tenant.plan.codigo;
    tenant.activarPlan(plan);
    await this.tenants.guardar(tenant);

    if (planAnterior !== plan.codigo) await this.moverModulosAlPlan(id, plan.codigo, planAnterior);
  }

  /**
   * Como al pagar: va DESPUÉS de activar y si falla no deshace nada, porque el
   * negocio ya quedó activo y vendiendo, que es lo que no puede fallar. Queda en
   * el log para ajustarlo a mano.
   */
  private async moverModulosAlPlan(id: UniqueEntityId, plan: string, planAnterior: string): Promise<void> {
    if (this.configuraciones === undefined) return;
    try {
      const configuracion = await this.configuraciones.buscarPorTenantId(id);
      if (configuracion === null) return;
      configuracion.ajustarModulosAlPlan(plan, planAnterior);
      await this.configuraciones.guardar(configuracion);
    } catch (error) {
      this.logger.error(
        `El negocio ${id.toString()} quedó activo en el plan ${plan}, pero no pudimos ajustar sus módulos`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}
