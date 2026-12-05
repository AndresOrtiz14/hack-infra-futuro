import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El pedido automático le pidió folios al SII y el SII los entregó: el CAF ya
 * está guardado y la caja puede seguir timbrando. Se emite una vez por pedido,
 * para que el dueño sepa que el sistema hizo un trámite a su nombre.
 */
export class FoliosPedidosSolos implements DomainEvent {
  readonly eventName = 'folios.pedidos_solos';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly tipoDte: number,
    /** Los que entregó el SII, contados del rango (no los que se pidieron). */
    readonly cantidad: number,
    readonly desde: number,
    readonly hasta: number,
  ) {
    this.occurredOn = new Date();
  }
}
