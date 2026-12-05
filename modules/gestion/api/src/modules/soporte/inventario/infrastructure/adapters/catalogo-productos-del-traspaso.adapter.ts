import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import {
  ProductoParaTraspaso,
  ProductosDelTraspasoPort,
} from '../../application/ports/productos-del-traspaso.port';

/**
 * Cumple `ProductosDelTraspasoPort` con el catálogo. Un traspaso lleva pocas
 * líneas (lo que cabe en un viaje), así que se piden de a una.
 */
@Injectable()
export class CatalogoProductosDelTraspasoAdapter implements ProductosDelTraspasoPort {
  constructor(private readonly productos: ProductoRepository) {}

  async datos(productoIds: string[]): Promise<Map<string, ProductoParaTraspaso>> {
    const resultado = new Map<string, ProductoParaTraspaso>();
    for (const id of new Set(productoIds)) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      if (producto === null) continue;
      resultado.set(id, { nombre: producto.nombre, unidad: producto.unidad, costo: producto.costo?.pesos ?? null });
    }
    return resultado;
  }
}
