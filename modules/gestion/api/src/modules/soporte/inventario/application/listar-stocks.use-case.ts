import { StockRepository } from '../domain/repositories/stock.repository';
import { StockDTO } from './consultar-stock.use-case';

/**
 * Todas las fichas de stock del tenant en una sola consulta (el tablero de
 * inventario del front antes hacía una request por producto).
 */
export class ListarStocksUseCase {
  constructor(private readonly stocks: StockRepository) {}

  async execute(): Promise<StockDTO[]> {
    const stocks = await this.stocks.listar();
    return stocks.map((s) => ({
      productoId: s.productoId.toString(),
      cantidad: s.cantidad,
      stockMinimo: s.stockMinimo,
      bajoMinimo: s.estaBajoMinimo(),
    }));
  }
}
