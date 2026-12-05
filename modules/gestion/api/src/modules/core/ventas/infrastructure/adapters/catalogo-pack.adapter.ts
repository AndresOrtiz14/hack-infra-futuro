import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { PackDeProducto, PackDeProductoPort } from '../../application/ports/pack-de-producto.port';

/** Cumple `PackDeProductoPort` con el catálogo. */
@Injectable()
export class CatalogoPackAdapter implements PackDeProductoPort {
  constructor(
    private readonly productos: ProductoRepository,
  ) {}

  async consultar(productoId: string): Promise<PackDeProducto | null> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    if (producto === null || !producto.seVendePorPack()) {
      return null;
    }
    return {
      nombre: producto.nombre,
      unidades: producto.unidadesPorPack as number,
      precio: (producto.precioPack as { pesos: number }).pesos,
      tasaIva: producto.tasaIvaDefault.codigo,
    };
  }
}
