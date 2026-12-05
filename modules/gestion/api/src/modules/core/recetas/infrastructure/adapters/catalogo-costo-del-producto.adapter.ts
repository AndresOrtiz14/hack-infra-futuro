import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';

/**
 * Cumple `CostoDelProductoPort` con el catálogo. Publica el evento del costo,
 * así el cambio queda en el historial de costos con origen `receta`.
 */
@Injectable()
export class CatalogoCostoDelProductoAdapter implements CostoDelProductoPort {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async fijarCostoPorReceta(productoId: string, costo: number): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    if (producto === null) return;
    producto.actualizarCosto(Money.desdePesos(costo), 'receta');
    await this.productos.guardar(producto);
    await this.publisher.publish(producto.pullDomainEvents());
  }
}
