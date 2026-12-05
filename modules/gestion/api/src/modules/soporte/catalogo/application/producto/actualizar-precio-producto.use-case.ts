import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';
import { exigirPrecioConfirmado } from './precio-confirmado';

export interface ActualizarPrecioProductoInput {
  id: string;
  precio: number;
  /** Quien lo escribió ya vio que no calza y dijo que sí (ver `precio-fuera-de-rango`). */
  confirmarPrecio?: boolean;
}

/** Publica `producto.precio-actualizado` (solo si el precio cambió). */
export class ActualizarPrecioProductoUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: ActualizarPrecioProductoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    exigirPrecioConfirmado({
      precioNuevo: input.precio,
      precioAnterior: producto.precio.pesos,
      costo: producto.costo?.pesos ?? null,
      exento: producto.tasaIvaDefault.codigo === '0',
      confirmado: input.confirmarPrecio === true,
    });
    producto.actualizarPrecio(Money.desdePesos(input.precio));
    await this.productos.guardar(producto);
    await this.publisher.publish(producto.pullDomainEvents());
  }
}
