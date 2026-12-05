import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { PresentacionesParaComprasPort } from '../../application/ports/presentaciones-para-compras.port';

/** Cumple `PresentacionesParaComprasPort` con el catálogo. Solo los productos de la factura. */
@Injectable()
export class CatalogoPresentacionesParaComprasAdapter implements PresentacionesParaComprasPort {
  constructor(private readonly productos: ProductoRepository) {}

  async presentacionesDe(
    productoIds: readonly string[],
  ): Promise<Map<string, { nombre: string; presentaciones: string[] }>> {
    const resultado = new Map<string, { nombre: string; presentaciones: string[] }>();
    for (const id of new Set(productoIds)) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      if (producto === null) continue;
      resultado.set(id, { nombre: producto.nombre, presentaciones: producto.presentaciones.map((p) => p.id) });
    }
    return resultado;
  }
}
