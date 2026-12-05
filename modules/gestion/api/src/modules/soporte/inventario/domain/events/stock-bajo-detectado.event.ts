import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Una operación hizo que el stock CRUZARA el mínimo hacia abajo. Se emite una
 * sola vez por cruce (no en cada salida que ya esté bajo mínimo): la alerta
 * se re-arma cuando el stock vuelve a superar el mínimo.
 */
export class StockBajoDetectado implements DomainEvent {
  readonly eventName = 'stock.bajo-detectado';
  readonly occurredOn = new Date();

  constructor(
    /** Id del agregado StockProducto. */
    readonly aggregateId: string,
    /** Id del producto (referencia al módulo catálogo). */
    readonly productoId: string,
    /** Cantidad que quedó tras la operación que cruzó el mínimo. */
    readonly cantidad: number,
    /** Stock mínimo configurado. */
    readonly minimo: number,
  ) {}

  /**
   * El nombre del producto, para que el aviso diga "Quedan pocos: Pisco Capel
   * 35° 1 L" y no un código. Opcional y después del constructor a propósito:
   * los eventos que ya están en el buzón no lo traen, y el que lo escucha cae a
   * "Un producto". El stock no conoce el catálogo, así que lo pone el
   * repositorio solo cuando hay aviso (ver `StockProducto.nombrarProductoEnLosAvisos`).
   */
  nombreProducto?: string;

  /**
   * El local donde quedaron pocos, para que el aviso se vea en ese local (o
   * mirando todos) y no en los demás. Lo pone el repositorio, que es quien sabe
   * en qué local se guardó; los eventos de antes no lo traen y se ven en todos.
   */
  sucursalId?: string;
}
