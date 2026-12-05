import { DomainEvent } from '@shared/domain/domain-event';

/** Detalle de una imputación dentro del payload del evento. */
export interface ImputacionRegistrada {
  readonly ventaId: string;
  /** Monto imputado en pesos CLP. */
  readonly monto: number;
}

/**
 * Un cobro pasó de borrador a pagado. La capa de aplicación lo consume para:
 * 1) acreditar la cuenta destino vía `Cuenta.aplicarMovimiento(+total)` (RN-14),
 * 2) descontar el pendiente de cada venta imputada (módulo ventas).
 */
export class CobroRegistradoEvent implements DomainEvent {
  readonly eventName = 'cobro.registrado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly cuentaDestinoId: string,
    /** Código del MedioPago: 'efectivo' | 'transferencia' | 'debito' | 'credito' | 'cheque'. */
    readonly medioPago: string,
    /** Total cobrado (Σ imputaciones) en pesos CLP. */
    readonly total: number,
    /** Fecha efectiva del pago (la `hoy` que recibió `pagar`). */
    readonly fechaPago: Date,
    readonly imputaciones: ReadonlyArray<ImputacionRegistrada>,
  ) {
    this.occurredOn = new Date();
  }
}
