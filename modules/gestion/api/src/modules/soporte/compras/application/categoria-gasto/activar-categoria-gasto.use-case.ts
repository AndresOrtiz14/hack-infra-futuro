import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';
import { CategoriaGastoNoEncontradaException } from '../../compras.exceptions';

export interface ActivarCategoriaGastoInput {
  id: string;
}

export class ActivarCategoriaGastoUseCase {
  constructor(private readonly categorias: CategoriaGastoRepository) {}

  async execute(input: ActivarCategoriaGastoInput): Promise<void> {
    const categoria = await this.categorias.buscarPorId(UniqueEntityId.desde(input.id));
    if (categoria == null) {
      throw new CategoriaGastoNoEncontradaException(input.id);
    }
    categoria.activar(); // RN-18: lanza si ya estaba activa
    await this.categorias.guardar(categoria);
  }
}
