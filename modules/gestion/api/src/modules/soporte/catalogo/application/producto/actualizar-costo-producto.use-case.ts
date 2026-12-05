import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { EventPublisher } from '@shared/application/event-publisher';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface ActualizarCostoProductoInput {
  id: string;
  /** null quita el costo. */
  costo: number | null;
}

export class ActualizarCostoProductoUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: ActualizarCostoProductoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.actualizarCosto(input.costo != null ? Money.desdePesos(input.costo) : null);
    await this.productos.guardar(producto);
    // Este caso de uso NUNCA publicaba sus eventos, y no se notaba porque
    // cambiar el costo no emitía ninguno. Desde que existe el historial de
    // costos, sin esto el cambio hecho a mano no quedaría anotado y el rastro
    // diría que todos los costos los movieron las compras.
    await this.publisher.publish(producto.pullDomainEvents());
  }
}
