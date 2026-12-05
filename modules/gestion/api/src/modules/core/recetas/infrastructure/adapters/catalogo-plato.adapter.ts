import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import {
  PlatoDelCatalogo,
  PlatoDelCatalogoPort,
} from '../../application/ports/plato-del-catalogo.port';

/** Lo que la base acepta como id de producto. Lo demás no existe, y preguntarlo rompería la consulta. */
const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cumple `PlatoDelCatalogoPort` con el catálogo.
 *
 * TRAE SOLO LOS PRODUCTOS QUE SE PIDEN, en una consulta (29-11-2026). Antes
 * traía el catálogo completo y filtraba en memoria, pensando en la carta de un
 * restaurant, que es chica. Pero esto se pregunta por cada renglón vendido, y
 * el minimarket de 785 productos los cargaba todos en cada renglón de cada
 * venta, aunque no tuviera ninguna receta.
 *
 * Incluye los desactivados a propósito, para que la carta pueda avisar "este
 * plato ya no está" en vez de mostrar un renglón vacío.
 */
@Injectable()
export class CatalogoPlatoAdapter implements PlatoDelCatalogoPort {
  constructor(private readonly productos: ProductoRepository) {}

  async consultar(productoIds: string[]): Promise<PlatoDelCatalogo[]> {
    const ids = [...new Set(productoIds)].filter((id) => ES_UUID.test(id));
    if (ids.length === 0) return [];
    const encontrados = await this.productos.buscarPorIds(ids.map((id) => UniqueEntityId.desde(id)));
    return encontrados.map((p) => ({
      id: p.id.toString(),
      nombre: p.nombre,
      precio: p.precio.pesos,
      activo: p.activo,
      tasaIva: p.tasaIvaDefault.codigo,
      costo: p.costo?.pesos ?? null,
      unidad: p.unidad,
      sePrepara: p.sePrepara,
    }));
  }
}
