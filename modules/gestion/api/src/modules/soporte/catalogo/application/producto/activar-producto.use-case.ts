import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface ActivarProductoInput {
  id: string;
}

export class ActivarProductoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: ActivarProductoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.activar(); // lanza si ya estaba activo
    await this.productos.guardar(producto);
  }
}
