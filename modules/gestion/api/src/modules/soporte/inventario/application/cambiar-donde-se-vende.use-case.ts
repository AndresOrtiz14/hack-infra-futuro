import { ComoSeReponePort } from './ports/como-se-repone.port';
import { DondeSeVendePort } from './ports/donde-se-vende.port';
import { LocalParaVenderNoDisponibleException, ProductoSinFichaDeStockException } from '../inventario.exceptions';

export interface CambiarDondeSeVendeInput {
  productoId: string;
  sucursalId: string;
  seVende: boolean;
}

/**
 * PRENDER O APAGAR UN PRODUCTO EN UN LOCAL (24-10-2026, decisión del dueño).
 *
 * Hasta acá todo producto nuevo se abría en todos los locales y no había forma
 * de decir "esto en el Norte no se vende". Apagado en un local no aparece en el
 * mostrador ni en el conteo de ese local, y su stock ahí se conserva: volver a
 * prenderlo lo deja como estaba.
 *
 * Solo en un local abierto del negocio, y no a lo que arma la cocina, que no
 * lleva ficha de stock (eso se decide con sus insumos).
 */
export class CambiarDondeSeVendeUseCase {
  constructor(
    private readonly dondeSeVende: DondeSeVendePort,
    private readonly comoSeRepone: ComoSeReponePort,
  ) {}

  /** Devuelve el nombre del local, para la bitácora. */
  async execute(input: CambiarDondeSeVendeInput): Promise<{ local: string; seVende: boolean }> {
    const local = (await this.dondeSeVende.locales(input.productoId)).find(
      (l) => l.sucursalId.toLowerCase() === input.sucursalId.toLowerCase(),
    );
    if (local === undefined) {
      throw new LocalParaVenderNoDisponibleException();
    }
    if (await this.comoSeRepone.loArmaLaCocina(input.productoId)) {
      throw new ProductoSinFichaDeStockException(input.productoId);
    }
    await this.dondeSeVende.cambiar(input.productoId, local.sucursalId, input.seVende);
    return { local: local.nombre, seVende: input.seVende };
  }
}
