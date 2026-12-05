import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface RenombrarProductoInput {
  id: string;
  nuevoNombre: string;
}

export class RenombrarProductoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: RenombrarProductoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.renombrar(input.nuevoNombre);
    await this.productos.guardar(producto);
  }
}
