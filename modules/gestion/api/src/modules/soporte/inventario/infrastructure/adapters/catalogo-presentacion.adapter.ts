import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { PresentacionProductoPort } from '../../application/ports/presentacion-producto.port';

/**
 * Cumple `PresentacionProductoPort` con el catálogo.
 *
 * Si el producto no existe, la cantidad pasa tal cual: quien decide qué hacer
 * con un producto inexistente es el caso de uso de stock, que va a fallar con
 * su propio error. Reventar acá cambiaría un "no existe el stock" claro por un
 * error de conversión que no le dice nada a nadie.
 */
@Injectable()
export class CatalogoPresentacionAdapter implements PresentacionProductoPort {
  constructor(
    private readonly productos: ProductoRepository,
  ) {}

  async unidadesDeBultos(productoId: string, bultos: number, presentacionId?: string | null): Promise<number> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    return producto?.unidadesDeBultos(bultos, presentacionId) ?? bultos;
  }
}
