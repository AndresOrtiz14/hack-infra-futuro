import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { TasaIvaDeProductoPort } from '../../application/ports/tasa-iva-de-producto.port';

/** Cumple `TasaIvaDeProductoPort` con el catálogo. */
@Injectable()
export class CatalogoTasaIvaAdapter implements TasaIvaDeProductoPort {
  constructor(private readonly productos: ProductoRepository) {}

  async tasasDe(productoIds: string[]): Promise<Map<string, string>> {
    const tasas = new Map<string, string>();
    for (const id of new Set(productoIds)) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      if (producto !== null) tasas.set(id, producto.tasaIvaDefault.codigo);
    }
    return tasas;
  }
}
