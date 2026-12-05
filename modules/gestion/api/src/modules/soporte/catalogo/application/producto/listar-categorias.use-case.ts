import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { categoriasParaMostrar } from '../../domain/busqueda-de-productos';

/**
 * LOS BOTONES DE CATEGORÍA DE LA PANTALLA PRODUCTOS.
 *
 * La pantalla los sacaba de la lista entera; con la lista de a una página no
 * le alcanza. Uno por estante ("lacteos" y "Lácteos" son el mismo), con la
 * forma mejor escrita y en orden alfabético (ver `categoriasParaMostrar`).
 */
export class ListarCategoriasUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(): Promise<string[]> {
    return categoriasParaMostrar(await this.productos.categoriasEscritas());
  }
}
