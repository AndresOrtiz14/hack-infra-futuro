import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockRepository } from '../domain/repositories/stock.repository';

export interface ConsultarStockInput {
  productoId: string;
}

export interface StockDTO {
  productoId: string;
  cantidad: number;
  stockMinimo: number;
  bajoMinimo: boolean;
}

export class ConsultarStockUseCase {
  constructor(private readonly stocks: StockRepository) {}

  async execute(input: ConsultarStockInput): Promise<StockDTO | null> {
    const stock = await this.stocks.buscarPorProducto(UniqueEntityId.desde(input.productoId));
    if (stock == null) {
      return null;
    }
    return {
      productoId: stock.productoId.toString(),
      cantidad: stock.cantidad,
      stockMinimo: stock.stockMinimo,
      bajoMinimo: stock.estaBajoMinimo(),
    };
  }
}
