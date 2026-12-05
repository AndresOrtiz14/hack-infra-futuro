import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaRepository } from '../domain/repositories/receta.repository';
import { PlatoDelCatalogoPort } from './ports/plato-del-catalogo.port';
import { convertirALaUnidadDelStock } from '../domain/unidades';
import { RecetaCircularException } from '../recetas.exceptions';

export interface SalidaDeStock {
  insumoId: string;
  /** Ya convertida a la unidad en que se lleva el stock de ese insumo. */
  cantidad: number;
}

/**
 * De un plato a lo que hay que descontar del depósito de verdad.
 *
 * Hace las dos cosas que una receta plana no puede:
 *
 * 1. **Convierte la unidad.** El cocinero escribe "300 g de carne" y el stock
 *    está en kilos, porque así se compra. Sin esto había que escribir 0,3 a
 *    mano, y una coma corrida de lugar descuenta diez veces más carne de la que
 *    se usó sin que nada avise.
 *
 * 2. **Baja por las sub recetas.** La salsa se prepara una vez y entra en
 *    cuatro platos. Como la salsa la arma la cocina, no tiene stock propio: lo
 *    que hay que descontar cuando sale un plato con salsa son los insumos DE LA
 *    SALSA. Sin esto el descuento moría en la salsa y el tomate nunca bajaba.
 *
 * El corte es claro: si el insumo lo arma la cocina Y tiene receta, se baja un
 * nivel más; si no, es mercadería del depósito y ahí termina.
 */
export class ExplotarRecetaService {
  /**
   * Hasta dónde baja. Una cadena de más de cinco niveles en un restaurant no
   * existe; si aparece, es un error de carga y es preferible cortar con un
   * mensaje que colgarse.
   */
  private static readonly PROFUNDIDAD_MAXIMA = 5;

  constructor(
    private readonly recetas: RecetaRepository,
    private readonly platos: PlatoDelCatalogoPort,
  ) {}

  async explotar(platoId: string, cantidadDePlatos: number): Promise<SalidaDeStock[]> {
    const acumulado = new Map<string, number>();
    await this.bajar(platoId, cantidadDePlatos, acumulado, [platoId]);
    return [...acumulado.entries()].map(([insumoId, cantidad]) => ({
      insumoId,
      // Tres decimales, como el stock: sin redondear, los flotantes dejan colas
      // de 0,30000000000000004 en cada movimiento del kardex.
      cantidad: Math.round(cantidad * 1000) / 1000,
    }));
  }

  /**
   * Lo que hay que descontar del depósito cuando este producto SE VENDE.
   *
   * Es `explotar` con la regla del inventario puesta adelante:
   *
   *   Un producto O lleva su propio stock, O se explota por receta.
   *   Nunca las dos, nunca ninguna.
   *
   * Si el producto lleva ficha propia devuelve VACÍO, porque lo que baja al
   * venderlo es él. Ese es el caso de la panadería: el pan tiene existencias y
   * su harina ya bajó en la producción, así que explotarle la receta al
   * venderlo la descontaría dos veces. Y es también el caso que hacía que en el
   * salón una sola venta de cuatro lomos descontara 1 kg de carne Y cuatro
   * unidades de lomo.
   *
   * POR QUÉ NO VA ADENTRO DE `explotar`: la producción SÍ tiene que explotar la
   * receta de algo que lleva ficha propia —el panadero amasó, y ahí gastó la
   * harina, se venda el pan o no—. La regla es de la VENTA, no del producto,
   * así que vive en el método que la venta llama.
   */
  async explotarAlVender(platoId: string, cantidadDePlatos: number): Promise<SalidaDeStock[]> {
    const [producto] = await this.platos.consultar([platoId]);
    if (producto?.sePrepara !== true) return [];
    return this.explotar(platoId, cantidadDePlatos);
  }

  private async bajar(
    platoId: string,
    cantidad: number,
    acumulado: Map<string, number>,
    cadena: string[],
  ): Promise<void> {
    if (cadena.length > ExplotarRecetaService.PROFUNDIDAD_MAXIMA) {
      throw new RecetaCircularException(cadena);
    }
    const receta = await this.recetas.buscarPorPlato(UniqueEntityId.desde(platoId));
    if (receta === null) return;

    const insumos = receta.insumos;
    const delCatalogo = new Map(
      (await this.platos.consultar(insumos.map((i) => i.insumoId.toString()))).map((p) => [
        p.id,
        p,
      ]),
    );

    for (const insumo of insumos) {
      const id = insumo.insumoId.toString();
      const producto = delCatalogo.get(id);
      // La conversión usa la unidad del PRODUCTO, no la del plato de arriba:
      // cada insumo se stockea en la suya.
      const enUnidadDelStock = convertirALaUnidadDelStock(
        insumo.cantidad,
        insumo.unidad,
        producto?.unidad ?? null,
      );
      const total = enUnidadDelStock * cantidad;

      // Sub receta: lo arma la cocina, así que no tiene stock propio y hay que
      // seguir bajando hasta la mercadería de verdad.
      if (producto?.sePrepara === true) {
        if (cadena.includes(id)) {
          throw new RecetaCircularException([...cadena, id]);
        }
        const subReceta = await this.recetas.buscarPorPlato(UniqueEntityId.desde(id));
        if (subReceta !== null) {
          await this.bajar(id, total, acumulado, [...cadena, id]);
          continue;
        }
        // Lo arma la cocina pero todavía no tiene receta cargada: no hay nada
        // que descontar. Descontarlo como si fuera mercadería dejaría su ficha
        // en negativo sin significado.
        continue;
      }

      acumulado.set(id, (acumulado.get(id) ?? 0) + total);
    }
  }
}
