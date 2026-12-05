import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { CostoAlVenderPort } from '../../application/ports/costo-al-vender.port';

/**
 * Cumple `CostoAlVenderPort` con el catálogo.
 *
 * Pide producto por producto y no el catálogo entero: una venta tiene un puñado
 * de renglones, y traer ochocientos productos para leerle el costo a cinco
 * sería pagar el catálogo completo en cada boleta del mostrador.
 */
@Injectable()
export class CatalogoCostoAlVenderAdapter implements CostoAlVenderPort {
  constructor(private readonly productos: ProductoRepository) {}

  async costosDe(productoIds: string[]): Promise<Map<string, number | null>> {
    const costos = new Map<string, number | null>();
    for (const id of new Set(productoIds)) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      if (producto !== null) costos.set(id, producto.costo?.pesos ?? null);
    }
    return costos;
  }
}
