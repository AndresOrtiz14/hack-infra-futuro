import { RecetaRepository } from '../domain/repositories/receta.repository';

/**
 * LO QUE SE COMPRA PARA PRODUCIR: los productos que entran como insumo en
 * alguna receta y que no tienen receta propia.
 *
 * Lo usa Producción para no ofrecer la harina ni la levadura en la lista de lo
 * que salió del horno (29-11-2026): anotar "12 de harina" como producción la
 * sumaba al stock y, si tenía receta, descontaba otra cosa. El insumo que SÍ
 * tiene receta (la masa madre que se prepara y entra en el pan) se sigue
 * ofreciendo: ese se produce de verdad.
 */
export class ListarInsumosDeRecetasUseCase {
  constructor(private readonly recetas: RecetaRepository) {}

  async execute(): Promise<string[]> {
    const conReceta = new Set((await this.recetas.listarPlatosConReceta()).map((id) => id.toString()));
    return (await this.recetas.listarInsumosUsados())
      .map((id) => id.toString())
      .filter((id) => !conReceta.has(id));
  }
}
