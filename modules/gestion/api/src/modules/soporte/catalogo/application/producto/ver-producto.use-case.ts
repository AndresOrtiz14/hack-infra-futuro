import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { productoAListItem, type ProductoListItem } from './listar-productos-activos.use-case';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * UN PRODUCTO SUELTO, ACTIVO O NO, CON LA FORMA DE LA LISTA.
 *
 * Con la lista de a una página, el producto que se quiere abrir ya no está
 * siempre en pantalla: "ver el plato" desde la receta llega a Productos con su
 * id, y ese plato puede estar en la página doce. Se pide solo él.
 *
 * Un id que no es un uuid (una dirección pegada a medias) es un producto que no
 * existe, no un error del sistema: la columna es uuid y Postgres respondería 500.
 */
export class VerProductoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(id: string): Promise<ProductoListItem> {
    if (!UUID.test(id)) throw new ProductoNoEncontradoException(id);
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
    if (producto === null) throw new ProductoNoEncontradoException(id);
    return productoAListItem(producto);
  }
}
