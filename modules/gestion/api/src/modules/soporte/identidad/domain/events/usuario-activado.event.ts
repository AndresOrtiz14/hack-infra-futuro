import { DomainEvent } from '@shared/domain/domain-event';

export class UsuarioActivadoEvent implements DomainEvent {
  readonly eventName = 'usuario.activado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly username: string,
  ) {
    this.occurredOn = new Date();
  }
}
