import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { StockRepository } from '../domain/repositories/stock.repository';
import { StockNoEncontradoException } from '../inventario.exceptions';
import { StockDTO } from './consultar-stock.use-case';

export interface ActualizarStockMinimoInput {
  productoId: string;
  stockMinimo: number;
}

/**
 * Fija el umbral de alerta de una ficha de stock YA abierta (a diferencia de
 * `AbrirStockProductoUseCase`, que solo lo puede fijar al abrir). No genera
 * movimiento (el mínimo es metadata, no una cantidad física), pero sí puede
 * publicar `stock.bajo-detectado` si el nuevo mínimo cruza el umbral — ver
 * `StockProducto.actualizarStockMinimo`.
 *
 * Pasa por `actualizarStockMinimoAtomico` y NO por `guardar`: el camino viejo
 * (leer sin lock, mutar, reescribir la ficha entera) le devolvía al saldo el
 * número de ANTES de la venta que cayera en el medio — tres botellas vendidas
 * reaparecían y el kardex quedaba desmintiendo a la ficha. El mínimo es
 * metadata: se escribe solo, y el saldo queda para los caminos con candado.
 */
export class ActualizarStockMinimoUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: ActualizarStockMinimoInput): Promise<StockDTO> {
    const stock = await this.stocks.actualizarStockMinimoAtomico(
      UniqueEntityId.desde(input.productoId),
      (ficha) => ficha.actualizarStockMinimo(input.stockMinimo),
    );
    if (stock == null) {
      throw new StockNoEncontradoException(input.productoId);
    }
    await this.publisher.publish(stock.pullDomainEvents());
    return {
      productoId: stock.productoId.toString(),
      cantidad: stock.cantidad,
      stockMinimo: stock.stockMinimo,
      bajoMinimo: stock.estaBajoMinimo(),
    };
  }
}
