import { ValueObject } from '@shared/domain/value-object';
import { Money } from '@shared/domain/value-objects/money.vo';
import { BilletajeInvalidoException } from '../../tesoreria.exceptions';

/** Los cortes que circulan en Chile, de mayor a menor. */
export const DENOMINACIONES_CLP = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10] as const;

export type DenominacionCLP = (typeof DENOMINACIONES_CLP)[number];

interface BilletajeProps {
  /** Cuántas unidades de cada corte se contaron. Solo cortes con cantidad > 0. */
  conteo: ReadonlyMap<DenominacionCLP, number>;
}

/**
 * El conteo del cajón corte por corte: tantos billetes de $10.000, tantas
 * monedas de $500. Es OPCIONAL en el cierre — el que cuenta a ojo y tipea el
 * total sigue pudiendo — pero cuando está, el total del cierre no se tipea:
 * SALE del conteo, y la diferencia con lo esperado queda explicada billete a
 * billete. Contra un "conté $187.230" pelado no hay revisión posible; contra
 * "9 de veinte y 3 de dos" sí.
 */
export class Billetaje extends ValueObject<{ conteo: [DenominacionCLP, number][] }> {
  private constructor(private readonly propsInternas: BilletajeProps) {
    // ValueObject compara por props: el Map se congela como pares ordenados
    // por denominación para que dos conteos iguales sean iguales.
    super({ conteo: [...propsInternas.conteo.entries()].sort((a, b) => b[0] - a[0]) });
  }

  /**
   * `conteo` como llega del borde: { "10000": 3, "500": 8 }. Se rechaza el
   * corte desconocido y la cantidad que no sea un entero no negativo; los
   * ceros se descartan (contar cero de algo es no contarlo).
   */
  static crear(conteo: Record<string, number>): Billetaje {
    const mapa = new Map<DenominacionCLP, number>();
    for (const [corte, cantidad] of Object.entries(conteo)) {
      const denominacion = Number(corte);
      if (!DENOMINACIONES_CLP.includes(denominacion as DenominacionCLP)) {
        throw new BilletajeInvalidoException(`el corte $${corte} no existe en pesos chilenos`);
      }
      if (!Number.isInteger(cantidad) || cantidad < 0) {
        throw new BilletajeInvalidoException(`la cantidad de $${corte} tiene que ser un entero no negativo`);
      }
      if (cantidad > 0) {
        mapa.set(denominacion as DenominacionCLP, cantidad);
      }
    }
    return new Billetaje({ conteo: mapa });
  }

  /** Cuánta plata suma el conteo. */
  total(): Money {
    let pesos = 0;
    for (const [denominacion, cantidad] of this.propsInternas.conteo) {
      pesos += denominacion * cantidad;
    }
    return Money.desdePesos(pesos);
  }

  /**
   * El conteo como objeto plano, para persistir y para el DTO.
   *
   * NO PROMETE ORDEN, y no es que se haya olvidado: no puede prometerlo.
   * Acá había un `sort` de mayor a menor —como se cuenta un cajón— que no
   * tenía ningún efecto, y lo descartan dos capas independientes:
   *
   * 1. Las claves son cadenas numéricas, o sea índices de array para el
   *    lenguaje, y JavaScript recorre esas claves SIEMPRE de menor a mayor
   *    sin importar en qué orden se insertaron. Es la especificación, no una
   *    rareza del motor.
   * 2. La columna es `jsonb` (`cierre_caja.billetaje`), y `jsonb` normaliza:
   *    reordena las claves por largo y después byte a byte, así que descarta
   *    el orden de entrada aunque el lenguaje lo hubiera conservado.
   *
   * El orden de presentación lo decide quien muestra, que además tiene
   * `DENOMINACIONES_CLP` para ordenar como quiera. Un objeto plano no tiene
   * dónde guardar un orden: si alguna vez hiciera falta garantizarlo en el
   * transporte, la forma tendría que ser pares `[corte, cantidad][]`, y eso
   * cambia el DTO, la columna y el front.
   */
  aRegistro(): Record<string, number> {
    const salida: Record<string, number> = {};
    for (const [denominacion, cantidad] of this.propsInternas.conteo) {
      salida[String(denominacion)] = cantidad;
    }
    return salida;
  }
}
