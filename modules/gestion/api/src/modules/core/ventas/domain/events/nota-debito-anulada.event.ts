import { DomainEvent } from '@shared/domain/domain-event';

export class NotaDebitoAnulada implements DomainEvent {
  readonly eventName = 'nota-debito.anulada';
  readonly occurredOn: Date;

  constructor(
    public readonly aggregateId: string,
    public readonly comprobanteId: string,
    public readonly folio: number,
  ) {
    this.occurredOn = new Date();
  }
}
