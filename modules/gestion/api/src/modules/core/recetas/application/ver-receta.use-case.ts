import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { costear, RecetaDTO } from './costear-receta';

export type { InsumoDeRecetaDTO, RecetaDTO } from './costear-receta';

/**
 * La receta de un plato, con el nombre de cada insumo.
 *
 * El nombre sale del catálogo y no se guarda en la receta: es el mismo motivo
 * que en la carta, un insumo renombrado no puede dejar la receta mintiendo.
 */
export class VerRecetaUseCase {
  constructor(
    private readonly recetas: RecetaRepository,
    private readonly platos: PlatoDelCatalogoPort,
  ) {}

  async execute(platoId: string): Promise<RecetaDTO | null> {
    const receta = await this.recetas.buscarPorPlato(UniqueEntityId.desde(platoId));
    if (receta === null) return null;
    // Se pide el plato JUNTO con sus insumos: hace falta su precio para poder
    // decir cuánto deja.
    const consultados = await this.platos.consultar([
      platoId,
      ...receta.insumos.map((i) => i.insumoId.toString()),
    ]);
    const porId = new Map(consultados.map((i) => [i.id, i]));
    return {
      platoId: receta.platoId.toString(),
      ...costear(
        receta.insumos.map((i) => ({
          insumoId: i.insumoId.toString(),
          cantidad: i.cantidad,
          unidad: i.unidad,
        })),
        porId,
        porId.get(platoId),
      ),
    };
  }
}
