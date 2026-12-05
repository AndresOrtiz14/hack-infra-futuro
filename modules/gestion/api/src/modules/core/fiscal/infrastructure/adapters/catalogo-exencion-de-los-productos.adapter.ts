import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { ExencionDeLosProductosPort } from '../../domain/ports/exencion-de-los-productos.port';

/** Cumple `ExencionDeLosProductosPort` con la tasa del producto en el catálogo. Una guía trae pocos renglones. */
@Injectable()
export class CatalogoExencionDeLosProductosAdapter implements ExencionDeLosProductosPort {
  constructor(private readonly productos: ProductoRepository) {}

  async exentos(productoIds: string[]): Promise<Set<string>> {
    const exentos = new Set<string>();
    for (const id of new Set(productoIds)) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      if (producto?.tasaIvaDefault.esExenta()) exentos.add(id);
    }
    return exentos;
  }
}
