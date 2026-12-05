import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Se aplicó un cargo o abono a la cuenta corriente de un cliente (RN-01: todo
 * movimiento queda en el kardex `movimientos_cta_cte`). Útil para auditoría y
 * notificaciones (ej. avisar al cliente que su deuda subió).
 */
export class MovimientoCtaCteAplicadoEvent implements DomainEvent {
  readonly eventName = 'cuenta-corriente.movimiento_aplicado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    /** 'cargo' | 'abono'. */
    readonly tipo: string,
    /** Monto del movimiento (siempre positivo) en pesos CLP. */
    readonly monto: number,
    /** 'venta' | 'nc' | 'nd' | 'cobro' | 'anulacion'. */
    readonly origen: string,
    /** Id del documento que originó el movimiento (venta, NC, ND o cobro). */
    readonly referenciaId: string,
    /** Saldo deudor resultante tras aplicar el movimiento, en pesos CLP. */
    readonly saldoDeudorResultante: number,
  ) {
    this.occurredOn = new Date();
  }
}
