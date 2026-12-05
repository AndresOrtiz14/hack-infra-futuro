import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { ComoSeReponePort } from '../../application/ports/como-se-repone.port';

/** Cumple `ComoSeReponePort` con el catálogo. */
@Injectable()
export class CatalogoComoSeReponeAdapter implements ComoSeReponePort {
  constructor(private readonly productos: ProductoRepository) {}

  async loArmaLaCocina(productoId: string): Promise<boolean> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    return producto?.sePrepara ?? false;
  }

  async minimoParaAvisar(productoId: string): Promise<number> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    return producto?.stockMinimo ?? 0;
  }
}
