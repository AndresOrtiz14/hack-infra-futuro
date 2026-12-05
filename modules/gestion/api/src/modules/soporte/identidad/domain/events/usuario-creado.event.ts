import { DomainEvent } from '@shared/domain/domain-event';

export class UsuarioCreadoEvent implements DomainEvent {
  readonly eventName = 'usuario.creado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly username: string,
    readonly esAdmin: boolean,
  ) {
    this.occurredOn = new Date();
  }
}
