import { StockRepository } from '../domain/repositories/stock.repository';
import { StockDTO } from './consultar-stock.use-case';

/** Productos con stock en o bajo su mínimo (alimenta la política P7 de reposición). */
export class ListarStockBajoMinimoUseCase {
  constructor(private readonly stocks: StockRepository) {}

  async execute(): Promise<StockDTO[]> {
    const stocks = await this.stocks.listarBajoMinimo();
    return stocks.map((s) => ({
      productoId: s.productoId.toString(),
      cantidad: s.cantidad,
      stockMinimo: s.stockMinimo,
      bajoMinimo: s.estaBajoMinimo(),
    }));
  }
}
