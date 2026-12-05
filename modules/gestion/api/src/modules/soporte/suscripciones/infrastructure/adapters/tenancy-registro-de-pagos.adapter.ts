import { Injectable } from '@nestjs/common';
import { RegistrarPagoDelPlanUseCase } from '@modules/tenancy/application/plan/registrar-pago-del-plan.use-case';
import { RegistrarCargoDeAdicionalesUseCase } from '@modules/tenancy/application/plan/registrar-cargo-de-adicionales.use-case';
import {
  CargoDeAdicionales,
  PagoConTarjeta,
  RegistroDePagosPort,
  ResultadoDelRegistro,
} from '../../application/ports/registro-de-pagos.port';

/**
 * Cumple `RegistroDePagosPort` con la única puerta que deja pagado a un
 * negocio: `RegistrarPagoDelPlanUseCase` de tenancy.
 *
 * Todo lo delicado lo hace esa puerta, en una transacción con la fila del
 * negocio tomada: la idempotencia por (proveedor, referencia), el
 * `pagadoHasta` al mayor entre el actual y el fin del período, el negocio
 * activo en el plan pagado (también si estaba en modo consulta, O3-RN4) y los
 * módulos del plan. Acá solo se traduce.
 */
@Injectable()
export class TenancyRegistroDePagosAdapter extends RegistroDePagosPort {
  constructor(
    private readonly registrar: RegistrarPagoDelPlanUseCase,
    private readonly registrarCargo: RegistrarCargoDeAdicionalesUseCase,
  ) {
    super();
  }

  async registrarPagoConTarjeta(pago: PagoConTarjeta): Promise<ResultadoDelRegistro> {
    const { resultado } = await this.registrar.execute({
      tenantId: pago.negocioId,
      proveedor: pago.proveedor,
      referenciaExterna: pago.referencia,
      plan: pago.plan,
      monto: pago.monto,
      periodo: { desde: pago.periodoDesde, hasta: pago.periodoHasta },
      // Lo registra la pasarela, no una persona.
      registradoPor: null,
      nota: pago.periodicidad === 'anual' ? 'Cobro anual con tarjeta' : 'Cobro mensual con tarjeta',
    });
    return resultado;
  }

  /** Por la otra puerta a propósito: esta no toca el `pagadoHasta` ni el plan. */
  registrarCargoDeAdicionales(cargo: CargoDeAdicionales): Promise<ResultadoDelRegistro> {
    return this.registrarCargo.execute({
      tenantId: cargo.negocioId,
      proveedor: cargo.proveedor,
      referenciaExterna: cargo.referencia,
      plan: cargo.plan,
      monto: cargo.monto,
      periodoDesde: cargo.periodoDesde,
      periodoHasta: cargo.periodoHasta,
      nota: cargo.nota,
      pagadoEl: cargo.pagadoEl,
    });
  }
}
