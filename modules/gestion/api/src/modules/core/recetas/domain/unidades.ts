import { UnidadDesconocidaException, UnidadesIncompatiblesException } from '../recetas.exceptions';

/**
 * A cuánto de la unidad base equivale cada unidad, por familia.
 *
 * Las familias existen para poder NEGARSE a convertir entre ellas: pasar de
 * gramos a litros necesita saber la densidad del ingrediente, que el sistema no
 * tiene y que además cambia por producto. Devolver un número igual sería
 * inventar el dato, y el que más caro sale inventar es el costo de un plato.
 *
 * Los nombres son los que el comerciante escribe de verdad en la unidad del
 * producto, con y sin punto, en singular y en plural.
 */
const FAMILIAS: Record<string, { familia: string; enBase: number }> = {
  // Peso. Base: kilo, porque es como se compra y como se stockea.
  kg: { familia: 'peso', enBase: 1 },
  kgs: { familia: 'peso', enBase: 1 },
  kgr: { familia: 'peso', enBase: 1 },
  kilo: { familia: 'peso', enBase: 1 },
  kilos: { familia: 'peso', enBase: 1 },
  kilogramo: { familia: 'peso', enBase: 1 },
  kilogramos: { familia: 'peso', enBase: 1 },
  g: { familia: 'peso', enBase: 0.001 },
  gr: { familia: 'peso', enBase: 0.001 },
  grs: { familia: 'peso', enBase: 0.001 },
  grm: { familia: 'peso', enBase: 0.001 },
  grms: { familia: 'peso', enBase: 0.001 },
  gramo: { familia: 'peso', enBase: 0.001 },
  gramos: { familia: 'peso', enBase: 0.001 },

  // Volumen. Base: litro.
  lt: { familia: 'volumen', enBase: 1 },
  lts: { familia: 'volumen', enBase: 1 },
  l: { familia: 'volumen', enBase: 1 },
  litro: { familia: 'volumen', enBase: 1 },
  litros: { familia: 'volumen', enBase: 1 },
  ml: { familia: 'volumen', enBase: 0.001 },
  mls: { familia: 'volumen', enBase: 0.001 },
  mililitro: { familia: 'volumen', enBase: 0.001 },
  mililitros: { familia: 'volumen', enBase: 0.001 },
  cc: { familia: 'volumen', enBase: 0.001 },
  cm3: { familia: 'volumen', enBase: 0.001 },

  // Piezas. No se convierte a nada más: media unidad de pan es media unidad.
  un: { familia: 'unidad', enBase: 1 },
  u: { familia: 'unidad', enBase: 1 },
  und: { familia: 'unidad', enBase: 1 },
  unid: { familia: 'unidad', enBase: 1 },
  uds: { familia: 'unidad', enBase: 1 },
  unidad: { familia: 'unidad', enBase: 1 },
  unidades: { familia: 'unidad', enBase: 1 },
};

function normalizar(unidad: string): string {
  return (unidad ?? '').trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
}

/**
 * LA MISMA CUENTA, SIN SUPONER NADA: lo que la receta dice que se usa se puede
 * pasar a la unidad del stock, o se rechaza.
 *
 * Es la que se usa AL GUARDAR la receta y al costearla. "1 bolsa" contra un
 * insumo que se lleva en kilos pasaba como 1 kilo, y "kgs" contra "kg" igual,
 * por suerte; con "bolsa" el plato descontaba un kilo de harina por cada bolsa
 * que el cocinero imaginaba de 25. Dos unidades distintas que la tabla no
 * conoce no se toman como iguales: se le pide a la persona que la escriba en
 * una que sí.
 */
export function convertirALaUnidadDelStockEstricto(
  cantidad: number,
  unidadDeLaReceta: string | null,
  unidadDelStock: string | null,
): number {
  const desde = normalizar(unidadDeLaReceta ?? '');
  const hasta = normalizar(unidadDelStock ?? '');
  if (desde !== '' && hasta !== '' && desde !== hasta) {
    const origen = FAMILIAS[desde];
    const destino = FAMILIAS[hasta];
    if (origen === undefined || destino === undefined) {
      throw new UnidadDesconocidaException(unidadDeLaReceta ?? '', unidadDelStock ?? '');
    }
  }
  return convertirALaUnidadDelStock(cantidad, unidadDeLaReceta, unidadDelStock);
}

/**
 * Cuántas unidades del stock consume una receta escrita en otra unidad.
 *
 * ES LO QUE EVITA LA CUENTA A MANO: el cocinero piensa en gramos ("300 g de
 * carne") y el stock está en kilos porque así se compra. Sin esto había que
 * escribir 0,3 y una coma corrida de lugar descuenta diez veces más carne de la
 * que se usó, sin que nada avise.
 *
 * Unidades iguales pasan tal cual: la unidad del catálogo es texto libre del
 * comerciante ("Bandeja", "Paquete"), y negarse a convertir lo que ya viene en
 * la misma unidad sería romper todas las recetas que ya existen.
 *
 * DOS DESCONOCIDAS DISTINTAS TAMBIÉN PASAN, PERO SOLO ACÁ, AL DESCONTAR: es la
 * cuenta que corre al vender y al producir, y negarse ahí dejaría al cajero sin
 * poder vender, o al panadero sin anotar la producción, por una receta vieja. Desde el 19-10 la receta
 * no se puede GUARDAR con unidades que no calzan
 * (`convertirALaUnidadDelStockEstricto`), y el costeo las muestra como "corrige
 * la unidad", así que lo viejo se ve y se arregla sin frenar el servicio.
 */
export function convertirALaUnidadDelStock(
  cantidad: number,
  unidadDeLaReceta: string | null,
  unidadDelStock: string | null,
): number {
  const desde = normalizar(unidadDeLaReceta ?? '');
  const hasta = normalizar(unidadDelStock ?? '');
  if (desde === '' || hasta === '' || desde === hasta) {
    return cantidad;
  }

  const origen = FAMILIAS[desde];
  const destino = FAMILIAS[hasta];
  // Alguna de las dos es texto libre del comerciante: no hay tabla que aplicar,
  // y suponer que son equivalentes es más seguro que negarse a descontar.
  if (origen === undefined || destino === undefined) {
    return cantidad;
  }
  if (origen.familia !== destino.familia) {
    throw new UnidadesIncompatiblesException(desde, hasta);
  }
  return (cantidad * origen.enBase) / destino.enBase;
}
