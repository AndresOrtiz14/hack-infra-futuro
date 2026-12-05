import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';

export interface CategoriaGastoListItem {
  id: string;
  nombre: string;
  activa: boolean;
}

export class ListarCategoriasActivasUseCase {
  constructor(private readonly categorias: CategoriaGastoRepository) {}

  async execute(): Promise<CategoriaGastoListItem[]> {
    const categorias = await this.categorias.listarActivas();
    return categorias.map((c) => ({
      id: c.id.toString(),
      nombre: c.nombre,
      activa: c.activa,
    }));
  }
}
