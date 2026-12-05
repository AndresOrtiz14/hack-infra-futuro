import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';
import {
  CategoriaGastoNoEncontradaException,
  NombreCategoriaGastoDuplicadoException,
} from '../../compras.exceptions';

export interface RenombrarCategoriaGastoInput {
  id: string;
  nuevoNombre: string;
}

export class RenombrarCategoriaGastoUseCase {
  constructor(private readonly categorias: CategoriaGastoRepository) {}

  async execute(input: RenombrarCategoriaGastoInput): Promise<void> {
    const categoria = await this.categorias.buscarPorId(UniqueEntityId.desde(input.id));
    if (categoria == null) {
      throw new CategoriaGastoNoEncontradaException(input.id);
    }
    // RN-17: solo chequea unicidad si el nombre realmente cambia (evita chocar consigo misma).
    const nuevo = input.nuevoNombre.trim();
    const cambia = nuevo.toLowerCase() !== categoria.nombre.toLowerCase();
    if (cambia && (await this.categorias.existeNombre(nuevo))) {
      throw new NombreCategoriaGastoDuplicadoException(nuevo);
    }
    categoria.renombrar(input.nuevoNombre); // valida no-vacío (RN-16)
    await this.categorias.guardar(categoria);
  }
}
