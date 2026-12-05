import { DomainEvent } from '@shared/domain/domain-event';
import { ItemRemitoDespachado } from './remito-emitido.event';

/**
 * Un remito emitido se anuló: la mercadería vuelve a bodega. El módulo
 * inventario lo escucha y repone el stock de cada ítem con productoId
 * (motivo 'anulacion_remito') — la reversa exacta de remito.emitido.
 */
export class RemitoAnulado implements DomainEvent {
  readonly eventName = 'remito.anulado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly numero: number,
    readonly items: ReadonlyArray<ItemRemitoDespachado>,
  ) {
    this.occurredOn = new Date();
  }
}
