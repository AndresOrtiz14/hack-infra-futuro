import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { HistorialDeProduccionPort } from './ports/historial-de-produccion.port';

export interface ProductoParaRevisar {
  productoId: string;
  nombre: string;
}

/**
 * A QUIÉNES HAY QUE PREGUNTARLES CÓMO SE REPONEN.
 *
 * La regla del inventario dice que un producto o lleva su propio stock, o se
 * explota por receta, nunca las dos. Pero hay una configuración en la que las
 * dos cosas conviven y NO se puede saber cuál quiso el comerciante:
 *
 *   receta cargada + ficha de stock propia + ninguna producción registrada
 *
 * Puede ser una panadería que todavía no anotó su primera horneada, y entonces
 * está perfecta. O puede ser un almacén que cargó la receta del sandwich y se
 * olvidó de marcar "se arma en el momento", y entonces ese producto no
 * descuenta NADA al venderse y su ficha se hunde en negativo con cada venta.
 *
 * EL SISTEMA NO ADIVINA. Marcarlos a todos como "se arma en el momento" le borraría
 * el stock a cualquier panadería o rotisería que produzca por tandas, que es
 * peor que el problema. Así que se listan y contesta el dueño, en una pregunta
 * que se entiende sin saber nada de esto: ¿lo armas en el momento, o lo haces
 * en tandas y lo guardas?
 */
export class RevisarComoSeReponeUseCase {
  constructor(
    private readonly recetas: RecetaRepository,
    private readonly catalogo: PlatoDelCatalogoPort,
    private readonly produccion: HistorialDeProduccionPort,
  ) {}

  async execute(): Promise<ProductoParaRevisar[]> {
    const platos = await this.recetas.listarPlatosConReceta();
    if (platos.length === 0) return [];

    const ids = platos.map((p) => p.toString());
    // El que ya se arma en el momento está bien configurado: no lleva ficha y su
    // receta se explota al venderlo. No hay nada que preguntarle.
    const conFichaPropia = (await this.catalogo.consultar(ids)).filter((p) => !p.sePrepara);
    if (conFichaPropia.length === 0) return [];

    const yaProdujeron = await this.produccion.losQueYaProdujeron(conFichaPropia.map((p) => p.id));
    return conFichaPropia
      .filter((p) => !yaProdujeron.has(p.id))
      .map((p) => ({ productoId: p.id, nombre: p.nombre }));
  }
}
