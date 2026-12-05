import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Se aplicó un movimiento al saldo de una cuenta (RN-02: `aplicarMovimiento`
 * es el ÚNICO punto de mutación del saldo). Este evento es la traza de
 * auditoría de cada peso que entra o sale.
 */
export class MovimientoDeCuentaAplicadoEvent implements DomainEvent {
  readonly eventName = 'cuenta.movimiento_aplicado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Delta en pesos CLP: positivo acredita, negativo debita. */
    readonly delta: number,
    /** Saldo de la cuenta en pesos CLP después de aplicar el delta. */
    readonly saldoResultante: number,
    readonly concepto: string,
  ) {
    this.occurredOn = new Date();
  }
}
