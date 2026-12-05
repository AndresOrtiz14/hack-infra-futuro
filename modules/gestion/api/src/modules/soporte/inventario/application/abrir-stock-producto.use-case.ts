import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { StockProducto } from '../domain/entities/stock-producto.entity';
import { StockRepository } from '../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../domain/repositories/movimiento-stock.repository';
import {
  ProductoDelStockNoEncontradoException,
  ProductoSinFichaDeStockException,
  StockYaAbiertoException,
} from '../inventario.exceptions';
import { ComoSeReponePort } from './ports/como-se-repone.port';
import { ProductosDelTraspasoPort } from './ports/productos-del-traspaso.port';

export interface AbrirStockProductoInput {
  productoId: string;
  cantidadInicial?: number;
  stockMinimo?: number;
}

export interface AbrirStockProductoOutput {
  id: string;
  cantidad: number;
}

/**
 * Abre la ficha de stock de un producto. La cantidad inicial (si la hay) entra
 * como movimiento 'inicial' para no romper la trazabilidad del ledger (RN-01).
 */
export class AbrirStockProductoUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly movimientos: MovimientoStockRepository,
    private readonly publisher: EventPublisher,
    private readonly comoSeRepone: ComoSeReponePort,
    /**
     * El catálogo del negocio, para no abrir fichas de productos ajenos.
     * Opcional para los tests de antes, que abren fichas de ids inventados.
     */
    private readonly catalogo?: ProductosDelTraspasoPort,
  ) {}

  async execute(input: AbrirStockProductoInput): Promise<AbrirStockProductoOutput> {
    const productoId = UniqueEntityId.desde(input.productoId);
    if ((await this.stocks.buscarPorProducto(productoId)) != null) {
      throw new StockYaAbiertoException(input.productoId);
    }
    // SOLO PRODUCTOS DE ESTE NEGOCIO (revisión del 28-11-2026). El catálogo
    // filtra por negocio: un id de otro no viene, y la ficha no se abre.
    if (this.catalogo !== undefined && !(await this.catalogo.datos([input.productoId])).has(input.productoId)) {
      throw new ProductoDelStockNoEncontradoException(input.productoId);
    }
    // Un plato no lleva existencias propias: lo que baja son sus insumos, por
    // la receta. Abrirle ficha lo deja hundiéndose en negativo con cada venta y
    // pidiendo reponer lo único que un restaurant no repone.
    if (await this.comoSeRepone.loArmaLaCocina(input.productoId)) {
      throw new ProductoSinFichaDeStockException(input.productoId);
    }
    const stock = StockProducto.crear({
      productoId,
      cantidadInicial: input.cantidadInicial,
      // Sin mínimo explícito, nace con el de la ficha del producto: si no, el
      // "avisar cuando queden 12" del producto nunca llegaba a Stock.
      stockMinimo: input.stockMinimo ?? (await this.comoSeRepone.minimoParaAvisar(input.productoId)),
    });
    await this.stocks.guardar(stock);
    for (const movimiento of stock.movimientos) {
      await this.movimientos.guardar(movimiento);
    }
    await this.publisher.publish(stock.pullDomainEvents());
    return { id: stock.id.toString(), cantidad: stock.cantidad };
  }
}
