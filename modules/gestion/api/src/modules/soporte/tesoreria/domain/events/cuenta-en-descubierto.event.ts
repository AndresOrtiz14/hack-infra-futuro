import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Un movimiento dejó la cuenta con saldo negativo (RN-04: se permite — la
 * caja real a veces queda descubierta — pero se avisa para que alguien mire).
 */
export class CuentaEnDescubiertoEvent implements DomainEvent {
  readonly eventName = 'cuenta.en_descubierto';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Saldo negativo resultante, en pesos CLP. */
    readonly saldo: number,
  ) {
    this.occurredOn = new Date();
  }
}
