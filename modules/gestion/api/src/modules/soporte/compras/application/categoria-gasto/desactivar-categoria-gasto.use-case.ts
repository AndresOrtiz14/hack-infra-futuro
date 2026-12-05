import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';
import { CategoriaGastoNoEncontradaException } from '../../compras.exceptions';

export interface DesactivarCategoriaGastoInput {
  id: string;
}

export class DesactivarCategoriaGastoUseCase {
  constructor(private readonly categorias: CategoriaGastoRepository) {}

  async execute(input: DesactivarCategoriaGastoInput): Promise<void> {
    const categoria = await this.categorias.buscarPorId(UniqueEntityId.desde(input.id));
    if (categoria == null) {
      throw new CategoriaGastoNoEncontradaException(input.id);
    }
    categoria.desactivar(); // RN-18: lanza si ya estaba inactiva
    await this.categorias.guardar(categoria);
  }
}
