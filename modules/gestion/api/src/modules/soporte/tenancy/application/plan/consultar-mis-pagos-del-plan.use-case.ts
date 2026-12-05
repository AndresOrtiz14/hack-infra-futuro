import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PagoDelPlanRepository } from '../../domain/repositories/pago-del-plan.repository';
import { ProveedorDePago } from '../../domain/entities/pago-del-plan.entity';
import { CodigoPlan } from '../../domain/value-objects/plan.vo';

/** Un cobro del plan como lo ve el negocio en la pestaña Plan. Es contrato con el front. */
export interface PagoDelPlanDelNegocio {
  /** ISO. Cuándo se cobró. */
  fecha: string;
  /** Pesos, IVA incluido. */
  monto: number;
  plan: CodigoPlan;
  /** Con qué se pagó: la pasarela (`flow`, `simulada`) o el medio, si lo anotamos a mano. */
  medio: ProveedorDePago;
  /** ISO. El mes que cubrió el cobro. `hasta` es el instante en que empieza el siguiente. */
  periodoDesde: string;
  periodoHasta: string;
  /** Qué se pagó, para mostrarlo tal cual. Un cargo de adicionales no paga el plan. */
  concepto: 'Plan' | 'Adicionales';
}

/** Lo que responde `GET /tenants/mis-pagos`. */
export interface MisPagosDelPlan {
  pagos: PagoDelPlanDelNegocio[];
}

/**
 * LO QUE LE COBRAMOS AL NEGOCIO, PARA QUE PUEDA MIRARLO (O3-RF11).
 *
 * Cada cobro con tarjeta ya quedaba anotado en la tabla de pagos, pero el
 * negocio no tenía dónde verlo: la pestaña Plan mostraba la tarjeta y el
 * próximo cobro, y nada de los anteriores. El que paga todos los meses tiene
 * que poder decir "el 12 me cobraron esto", sobre todo mientras el documento
 * tributario de cada cobro se emite a mano.
 *
 * Es una lectura del negocio de la sesión y nada más: no cruza negocios y no
 * dice nada que el negocio no sepa de sí mismo. De la tarjeta no sale nada
 * acá; los últimos cuatro los dice la suscripción en `GET /tenants/mi-plan`.
 */
export class ConsultarMisPagosDelPlanUseCase {
  constructor(private readonly pagos: PagoDelPlanRepository) {}

  async execute(tenantId: string): Promise<MisPagosDelPlan> {
    const pagos = await this.pagos.listarDelNegocio(UniqueEntityId.desde(tenantId));
    return {
      // Del más nuevo al más viejo, como los devuelve el repositorio.
      pagos: pagos.map((pago) => ({
        fecha: pago.pagadoEl.toISOString(),
        monto: pago.monto.pesos,
        plan: pago.plan.codigo,
        medio: pago.proveedor,
        periodoDesde: pago.periodoDesde.toISOString(),
        periodoHasta: pago.periodoHasta.toISOString(),
        concepto: pago.concepto === 'adicionales' ? 'Adicionales' : 'Plan',
      })),
    };
  }
}
