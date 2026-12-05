import { DomainEvent } from '@shared/domain/domain-event';

/** Se dio de alta una cuenta de dinero del tenant. */
export class CuentaCreadaEvent implements DomainEvent {
  readonly eventName = 'cuenta.creada';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
    /** Código del TipoCuenta: 'caja' | 'banco' | 'billetera_digital'. */
    readonly tipo: string,
    /** Saldo inicial en pesos CLP. */
    readonly saldoInicial: number,
  ) {
    this.occurredOn = new Date();
  }
}
