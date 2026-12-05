import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface DefinirEscalonesPrecioInput {
  id: string;
  /** Vacío borra la lista: el producto vuelve a venderse a un solo precio. */
  escalones: Array<{ desde: number; precio: number }>;
}

/**
 * Define la lista mayorista de un producto.
 *
 * Es lo que la bodega llama "la lista": 1 a 9 un precio, 10 a 49 otro, 50 o más
 * otro. Sin esto el que atiende hacía la cuenta a mano y escribía el precio en
 * la línea, que es exactamente donde se pierde el margen.
 */
export class DefinirEscalonesPrecioUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: DefinirEscalonesPrecioInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.definirEscalonesDePrecio(
      input.escalones.map((e) => ({ desde: e.desde, precio: Money.desdePesos(e.precio) })),
    );
    await this.productos.guardar(producto);
  }
}
