import { Receta } from '../domain/entities/receta.entity';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { convertirALaUnidadDelStockEstricto } from '../domain/unidades';
import { PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { CostoDelProductoPort } from './ports/costo-del-producto.port';
import { costear } from './costear-receta';
import {
  ErrorDeRecetas,
  ProductoDeLaRecetaNoEncontradoException,
  RecetaConUnidadQueNoCalzaException,
} from '../recetas.exceptions';

/** Define (o redefine) qué consume un producto. */
export class DefinirRecetaUseCase {
  constructor(
    private readonly recetas: RecetaRepository,
    private readonly platos: PlatoDelCatalogoPort,
    /** Opcional: sin él la receta se guarda igual, solo que el costo no se escribe en la ficha. */
    private readonly costos?: CostoDelProductoPort,
  ) {}

  async execute(input: {
    platoId: string;
    insumos: Array<{ insumoId: string; cantidad: number; unidad?: string | null }>;
  }): Promise<{ costo: number | null }> {
    // Se comprueba que el producto y TODOS los insumos existan: una receta con un
    // id inventado descontaría nada y nadie entendería por qué el stock no baja.
    const ids = [input.platoId, ...input.insumos.map((i) => i.insumoId)];
    const consultados = await this.platos.consultar(ids);
    const porId = new Map(consultados.map((p) => [p.id, p]));
    for (const id of ids) {
      if (!porId.has(id)) {
        throw new ProductoDeLaRecetaNoEncontradoException(id);
      }
    }

    // LAS UNIDADES SE REVISAN AL GUARDAR, no al vender ni al producir. Antes
    // "300 ml" de un insumo que se lleva en kilos se guardaba sin problema y
    // reventaba recién al vender o al anotar la producción; y "1 bolsa" contra
    // kilos se tomaba como 1 kilo. Acá se rechaza con el nombre del insumo.
    for (const insumo of input.insumos) {
      const delCatalogo = porId.get(insumo.insumoId);
      try {
        convertirALaUnidadDelStockEstricto(
          insumo.cantidad,
          insumo.unidad ?? null,
          delCatalogo?.unidad ?? null,
        );
      } catch (error) {
        if (error instanceof ErrorDeRecetas) {
          throw new RecetaConUnidadQueNoCalzaException(
            delCatalogo?.nombre ?? 'Insumo',
            error.message,
          );
        }
        throw error;
      }
    }

    await this.recetas.guardar(Receta.crear(input));

    // EL COSTO QUEDA EN LA FICHA DEL PRODUCTO, si se puede calcular entero
    // (todos los insumos con costo). Es lo que le dice a la panadería cuánto le
    // cuesta el kilo de pan: el margen, el "qué te deja" de Productos y el valor
    // del stock lo leen de la ficha. Con un insumo sin costo no se escribe nada:
    // un costo a medias es más bajo que el real y haría que el producto
    // pareciera dejar más de lo que deja.
    const { costo } = costear(input.insumos, porId, porId.get(input.platoId));
    if (costo !== null && this.costos !== undefined) {
      await this.costos.fijarCostoPorReceta(input.platoId, costo);
    }
    return { costo };
  }
}
