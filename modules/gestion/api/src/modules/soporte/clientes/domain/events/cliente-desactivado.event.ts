import { DomainEvent } from '@shared/domain/domain-event';

/** Un cliente fue desactivado (soft delete: deja de ofrecerse para ventas nuevas). */
export class ClienteDesactivadoEvent implements DomainEvent {
  readonly eventName = 'cliente.desactivado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
  ) {
    this.occurredOn = new Date();
  }
}
