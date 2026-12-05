import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { GastoRepository } from '../../domain/repositories/gasto.repository';

export interface ListarGastosPorCategoriaInput {
  categoriaId: string;
}

export interface GastoListItem {
  id: string;
  descripcion: string;
  monto: number;
  fecha: Date;
  estado: string;
  /** El local del gasto, o `null` si es General del negocio. */
  sucursalId: string | null;
}

export class ListarGastosPorCategoriaUseCase {
  constructor(private readonly gastos: GastoRepository) {}

  async execute(input: ListarGastosPorCategoriaInput): Promise<GastoListItem[]> {
    const gastos = await this.gastos.listarPorCategoria(UniqueEntityId.desde(input.categoriaId));
    return gastos.map((g) => ({
      id: g.id.toString(),
      descripcion: g.descripcion,
      monto: g.monto.pesos,
      fecha: g.fecha,
      estado: g.estado.codigo,
      sucursalId: g.sucursalId,
    }));
  }
}
