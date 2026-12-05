import { DomainEvent } from '@shared/domain/domain-event';

export class UsuarioDesactivadoEvent implements DomainEvent {
  readonly eventName = 'usuario.desactivado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly username: string,
  ) {
    this.occurredOn = new Date();
  }
}
