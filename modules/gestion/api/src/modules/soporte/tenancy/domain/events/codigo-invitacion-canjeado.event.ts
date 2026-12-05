import { DomainEvent } from '@shared/domain/domain-event';

/** Se canjeó un uso de un código de invitación (registro con llave, Fase 3). */
export class CodigoInvitacionCanjeado implements DomainEvent {
  readonly eventName = 'codigo-invitacion.canjeado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly codigo: string,
    readonly usosRestantes: number,
  ) {}
}
