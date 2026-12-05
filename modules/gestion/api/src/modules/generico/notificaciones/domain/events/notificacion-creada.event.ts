import { DomainEvent } from '@shared/domain/domain-event';

/** Se generó una notificación interna nueva (banner/campanita/panel). */
export class NotificacionCreadaEvent implements DomainEvent {
  readonly eventName = 'notificacion.creada';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Código del catálogo de TipoNotificacion (ej. 'stock_bajo'). */
    readonly tipo: string,
    readonly titulo: string,
    /** Id del usuario destinatario, o null si es para todo el tenant. */
    readonly destinatarioId: string | null,
  ) {
    this.occurredOn = new Date();
  }
}
