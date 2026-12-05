import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/** Una factura de compra pendiente se pagó desde una cuenta de tesorería. */
export class CompraPagada implements DomainEvent {
  readonly eventName = 'compra.pagada';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly proveedorId: string,
    readonly cuentaId: string,
    readonly medioPago: string,
    readonly total: Money,
  ) {}
}
