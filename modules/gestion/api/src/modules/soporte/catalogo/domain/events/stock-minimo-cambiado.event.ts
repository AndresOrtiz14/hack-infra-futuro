import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Cambió el "avisar cuando queden" del producto.
 *
 * Existe porque el mínimo vive en dos lados: en la ficha del producto (lo que
 * se escribe en Productos o en la columna del Excel) y en la ficha de stock de
 * cada local (lo que miran Stock y "Para reponer"). Sin este aviso, el de la
 * ficha del producto nunca llegaba a Stock: se guardaba y nadie lo leía.
 */
export class StockMinimoCambiado implements DomainEvent {
  readonly eventName = 'producto.stock-minimo-cambio';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    /** El mínimo nuevo, en la unidad de venta. 0 apaga el aviso. */
    readonly stockMinimo: number,
  ) {}
}
