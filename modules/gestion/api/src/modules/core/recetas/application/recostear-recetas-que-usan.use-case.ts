import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { CostoDelProductoPort } from './ports/costo-del-producto.port';
import { costear } from './costear-receta';

/**
 * CAMBIÓ EL COSTO DE UN INSUMO: LOS PRODUCTOS QUE LO USAN SE RECOSTEAN (29-11-2026).
 *
 * El costo del producto con receta se escribía en su ficha solo al guardar la
 * receta. Si después subía la harina en una compra, Productos y Reportes
 * seguían con el costo viejo del pan, y el margen mentía.
 *
 * Baja por las sub recetas: si la harina está en la masa madre y la masa madre
 * en el pan, cambian los dos, en ese orden. Cada producto se mira una vez
 * (una receta circular no da vueltas para siempre) y hasta cinco niveles, el
 * mismo tope que el descuento de insumos.
 *
 * Misma regla que al guardar la receta: con un insumo sin costo no se escribe
 * nada, porque un costo a medias es más bajo que el real.
 *
 * Devuelve los productos cuyo costo cambió.
 */
export class RecostearRecetasQueUsanUseCase {
  private static readonly PROFUNDIDAD_MAXIMA = 5;

  constructor(
    private readonly recetas: RecetaRepository,
    private readonly platos: PlatoDelCatalogoPort,
    private readonly costos: CostoDelProductoPort,
  ) {}

  async execute(insumoId: string): Promise<string[]> {
    const cambiados: string[] = [];
    const vistos = new Set<string>([insumoId]);
    let frontera = [insumoId];
    for (let nivel = 0; nivel < RecostearRecetasQueUsanUseCase.PROFUNDIDAD_MAXIMA && frontera.length > 0; nivel++) {
      const platos = (await this.recetas.platosQueUsan(frontera.map((id) => UniqueEntityId.desde(id))))
        .map((id) => id.toString())
        .filter((id) => !vistos.has(id));
      const siguientes: string[] = [];
      for (const platoId of platos) {
        vistos.add(platoId);
        if (await this.recostear(platoId)) {
          cambiados.push(platoId);
          siguientes.push(platoId);
        }
      }
      frontera = siguientes;
    }
    return cambiados;
  }

  /** `true` si el costo de la ficha cambió. */
  private async recostear(platoId: string): Promise<boolean> {
    const receta = await this.recetas.buscarPorPlato(UniqueEntityId.desde(platoId));
    if (receta === null) return false;
    const insumos = receta.insumos.map((i) => ({
      insumoId: i.insumoId.toString(),
      cantidad: i.cantidad,
      unidad: i.unidad,
    }));
    const porId = new Map(
      (await this.platos.consultar([platoId, ...insumos.map((i) => i.insumoId)])).map((p) => [p.id, p]),
    );
    const plato = porId.get(platoId);
    if (plato === undefined) return false;
    const { costo } = costear(insumos, porId, plato);
    if (costo === null || costo === plato.costo) return false;
    await this.costos.fijarCostoPorReceta(platoId, costo);
    return true;
  }
}
