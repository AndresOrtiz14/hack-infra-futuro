import { DomainEvent } from '@shared/domain/domain-event';

/** Se registró un cliente nuevo en el CRM del tenant. */
export class ClienteCreadoEvent implements DomainEvent {
  readonly eventName = 'cliente.creado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
    /** Forma canónica del RUT ('76123456-0') o null si no tiene. */
    readonly rut: string | null,
    readonly esConsumidorFinal: boolean,
  ) {
    this.occurredOn = new Date();
  }
}
