import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';
import { CategoriaNoEncontradaException, CategoriaPredefinidaException } from '../../tesoreria.exceptions';

/**
 * Elimina una categoría PROPIA (RN-33: las predefinidas no se tocan — son el
 * vocabulario común del sistema). Las cuentas que la usaban quedan sin
 * categoría, no rotas: eso lo garantiza el contrato de `eliminar` en el
 * repositorio, que desvincula y borra en la misma transacción.
 */
export class EliminarCategoriaUseCase {
  constructor(private readonly categorias: CategoriaDeCajaRepository) {}

  async execute(input: { categoriaId: string }): Promise<void> {
    const id = UniqueEntityId.desde(input.categoriaId);
    const categoria = await this.categorias.buscarPorId(id);
    if (categoria == null) {
      throw new CategoriaNoEncontradaException(input.categoriaId);
    }
    if (categoria.predefinida) {
      throw new CategoriaPredefinidaException(categoria.nombre);
    }
    await this.categorias.eliminar(id);
  }
}
