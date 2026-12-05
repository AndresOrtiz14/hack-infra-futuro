import { DomainEvent } from '@shared/domain/domain-event';

export class NotaCreditoAnulada implements DomainEvent {
  readonly eventName = 'nota-credito.anulada';
  readonly occurredOn: Date;

  constructor(
    public readonly aggregateId: string,
    public readonly comprobanteId: string,
    public readonly folio: number,
  ) {
    this.occurredOn = new Date();
  }
}
