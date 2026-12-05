import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../../../domain/entities/tenant.entity';
import { PagoDelPlan } from '../../../domain/entities/pago-del-plan.entity';
import {
  PagoDelPlanRepository,
  ResultadoRegistroDePago,
} from '../../../domain/repositories/pago-del-plan.repository';
import { TenantRepository } from '../../../domain/repositories/tenant.repository';

/**
 * Doble de test de `PagoDelPlanRepository`. En memoria no hay carreras, así
 * que "atómico" es leer, aplicar y guardar seguido; lo que sí respeta es el
 * contrato: (proveedor, referencia) repetido responde `ya-estaba` sin tocar
 * el negocio.
 */
export class InMemoryPagoDelPlanRepository implements PagoDelPlanRepository {
  private readonly pagos: PagoDelPlan[] = [];

  constructor(private readonly tenants: TenantRepository) {}

  async registrarAtomico(
    tenantId: UniqueEntityId,
    proveedor: string,
    referenciaExterna: string,
    aplicar: (tenant: Tenant) => PagoDelPlan,
  ): Promise<ResultadoRegistroDePago> {
    const tenant = await this.tenants.buscarPorId(tenantId);
    if (tenant === null) {
      return { estado: 'negocio-no-encontrado' };
    }
    const existente = this.pagos.find(
      (p) => p.proveedor === proveedor && p.referenciaExterna === referenciaExterna,
    );
    if (existente !== undefined) {
      return { estado: 'ya-estaba', pago: existente, tenant };
    }
    const pago = aplicar(tenant);
    this.pagos.push(pago);
    await this.tenants.guardar(tenant);
    return { estado: 'registrado', pago, tenant };
  }

  anotarSinTocarElNegocio(pago: PagoDelPlan): Promise<'registrado' | 'ya_estaba'> {
    if (this.pagos.some((p) => p.proveedor === pago.proveedor && p.referenciaExterna === pago.referenciaExterna)) {
      return Promise.resolve('ya_estaba');
    }
    this.pagos.push(pago);
    return Promise.resolve('registrado');
  }

  listarDelNegocio(tenantId: UniqueEntityId): Promise<PagoDelPlan[]> {
    return Promise.resolve(
      this.pagos.filter((p) => p.tenantId.equals(tenantId)).sort((a, b) => b.pagadoEl.getTime() - a.pagadoEl.getTime()),
    );
  }
}
