import { DomainEvent } from '@shared/domain/domain-event';

/** Se abrió la cuenta corriente (cuentas por cobrar) de un cliente, en saldo cero. */
export class CuentaCorrienteCreadaEvent implements DomainEvent {
  readonly eventName = 'cuenta-corriente.creada';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
  ) {
    this.occurredOn = new Date();
  }
}
