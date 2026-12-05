import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';

export interface ProductoConReceta {
  productoId: string;
  nombre: string;
}

/**
 * Los productos que tienen receta cargada, con su nombre.
 *
 * Es la lista de la pantalla Recetas. Antes la armaba el front con los platos
 * de la carta del salón; cuando el restaurant salió de HiGestio (19-10-2026)
 * esa fuente se fue, y un pan con receta y producción anotada desaparecía de
 * la lista aunque su receta siguiera descontando harina.
 *
 * El nombre sale del catálogo, como en `VerRecetaUseCase`: un producto
 * renombrado no puede dejar la lista mintiendo. Si el producto ya no está en el
 * catálogo, no se lista: no hay ficha que abrir.
 */
export class ListarProductosConRecetaUseCase {
  constructor(
    private readonly recetas: RecetaRepository,
    private readonly productos: PlatoDelCatalogoPort,
  ) {}

  async execute(): Promise<ProductoConReceta[]> {
    const ids = (await this.recetas.listarPlatosConReceta()).map((id) => id.toString());
    if (ids.length === 0) return [];
    const delCatalogo = await this.productos.consultar(ids);
    return delCatalogo
      .map((p) => ({ productoId: p.id, nombre: p.nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }
}
