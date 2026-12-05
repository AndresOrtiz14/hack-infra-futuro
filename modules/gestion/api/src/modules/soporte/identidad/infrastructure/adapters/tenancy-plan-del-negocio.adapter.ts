import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { limitesDe } from '@modules/tenancy/application/sucursal/limites-por-plan';
import { nombreDelPlan } from '@modules/tenancy/application/plan/precios-por-plan';
import {
  PlanDelNegocioPort,
  TopeDeUsuarios,
} from '../../application/ports/plan-del-negocio.port';

/**
 * Cumple `PlanDelNegocioPort` con el plan que administra tenancy.
 *
 * Si el tenant no existe en la tabla (pasa en instalaciones viejas y en tests
 * que firman un token sin registrar la empresa) NO se bloquea el alta: se
 * devuelve "sin tope". Un tope es una decisión comercial, y aplicarlo por un
 * dato que falta sería dejar a un negocio sin poder agregar gente por un
 * problema nuestro.
 */
@Injectable()
export class TenancyPlanDelNegocioAdapter implements PlanDelNegocioPort {
  constructor(private readonly tenants: TenantRepository) {}

  async topeDeUsuarios(): Promise<TopeDeUsuarios> {
    const tenant = await this.tenants.buscarPorId(
      UniqueEntityId.desde(TenantContext.currentTenantId()),
    );
    if (tenant === null) {
      return { tope: Infinity, porLocal: Infinity, plan: 'sin plan' };
    }
    return {
      tope: limitesDe(tenant.plan.codigo, tenant.adicionalesEl(new Date())).usuarios,
      // Las personas ya no se cuentan por local (08-11-2026).
      porLocal: Infinity,
      plan: nombreDelPlan(tenant.plan.codigo),
    };
  }
}
