import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { PagoDelPlan, ProveedorDePago } from '../../domain/entities/pago-del-plan.entity';
import { PagoDelPlanRepository } from '../../domain/repositories/pago-del-plan.repository';
import { Plan } from '../../domain/value-objects/plan.vo';

export interface RegistrarCargoDeAdicionalesInput {
  tenantId: string;
  proveedor: ProveedorDePago;
  /** Única por proveedor: repetir el mismo cargo no lo anota de nuevo. */
  referenciaExterna: string;
  plan: string;
  monto: number;
  periodoDesde: Date;
  periodoHasta: Date;
  nota: string;
  pagadoEl: Date;
}

/**
 * UN CARGO DE ADICIONALES, ANOTADO PARA QUE SALGA EN "MIS PAGOS".
 *
 * Es a propósito otra puerta que `RegistrarPagoDelPlanUseCase`: esa corre el
 * `pagadoHasta` y deja al negocio activo en el plan. Un cargo de adicionales no
 * paga el plan, así que acá no se lee ni se escribe la fila del negocio.
 */
export class RegistrarCargoDeAdicionalesUseCase {
  constructor(private readonly pagos: PagoDelPlanRepository) {}

  execute(input: RegistrarCargoDeAdicionalesInput): Promise<'registrado' | 'ya_estaba'> {
    return this.pagos.anotarSinTocarElNegocio(
      PagoDelPlan.crear({
        tenantId: UniqueEntityId.desde(input.tenantId),
        proveedor: input.proveedor,
        referenciaExterna: input.referenciaExterna,
        plan: Plan.desdeCodigo(input.plan),
        monto: Money.desdePesos(input.monto),
        periodoDesde: input.periodoDesde,
        periodoHasta: input.periodoHasta,
        registradoPor: null,
        nota: input.nota,
        pagadoEl: input.pagadoEl,
        concepto: 'adicionales',
      }),
    );
  }
}
