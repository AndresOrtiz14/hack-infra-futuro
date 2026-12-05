import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface DesactivarProductoInput {
  id: string;
}

export class DesactivarProductoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: DesactivarProductoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.desactivar(); // lanza si ya estaba inactivo
    await this.productos.guardar(producto);
  }
}
