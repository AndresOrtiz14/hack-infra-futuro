import { conMiles } from './format'

/**
 * LAS LISTAS LARGAS SE MUESTRAN DE A POCO.
 *
 * Una botillería con 2.149 productos abría Stock y el navegador dibujaba las
 * 2.149 filas de una vez, cada una con sus botones: casi trece mil botones,
 * unas trescientas pantallas de largo y más de dos segundos con la pantalla
 * pegada en un computador bueno. En Productos, ciento quince pantallas. Nadie
 * mira la fila mil ochocientos bajando con la rueda: la busca.
 *
 * Así que se dibujan las primeras 50 y al final hay un botón para ver otras 50.
 * El buscador y las pestañas siguen mirando TODA la lista: cortar es lo último
 * que se hace, sobre lo que ya calzó. Y cuando cambia lo que se está buscando,
 * se vuelve a las primeras 50, porque es otra lista.
 */
export const DE_A_CUANTOS = 50

/** El pedazo de la lista que se dibuja, y lo que falta. */
export interface Tramo<T> {
  /** Las filas que se dibujan. */
  visibles: T[]
  /** Cuántas calzaron en total con lo que se está buscando. */
  total: number
  /** Cuántas quedan sin dibujar. */
  quedan: number
  /** Cuántas aparecen al tocar "Ver más": 50, o las que queden si son menos. */
  siguiente: number
}

export function deAPoco<T>(lista: readonly T[], mostrando: number, paso = DE_A_CUANTOS): Tramo<T> {
  // Un número raro (cero, negativo, NaN) no puede dejar la tabla vacía: se
  // muestra al menos el primer pedazo.
  const cuantos = Number.isFinite(mostrando) && mostrando >= paso ? Math.floor(mostrando) : paso
  const visibles = lista.slice(0, cuantos)
  const quedan = lista.length - visibles.length
  return { visibles, total: lista.length, quedan, siguiente: Math.min(paso, quedan) }
}

/**
 * Lo que se acuerda la pantalla: cuántas filas está mostrando y para qué
 * búsqueda. La `clave` junta todo lo que filtra (la pestaña, lo escrito, la
 * categoría).
 */
export interface Avance {
  clave: string
  mostrando: number
}

/**
 * CUÁNTAS MOSTRAR AHORA.
 *
 * Si la búsqueda es la misma, las que ya se estaban mostrando: el que bajó
 * hasta la fila 120 y anotó que llegó mercadería no puede volver a la fila 1
 * porque la lista se recargó. Si la búsqueda cambió, las primeras 50: lo de
 * antes era otra lista.
 */
export function cuantosMostrar(avance: Avance, claveActual: string, paso = DE_A_CUANTOS): number {
  return avance.clave === claveActual ? avance.mostrando : paso
}

/** El avance después de tocar "Ver más". */
export function verMas(avance: Avance, claveActual: string, paso = DE_A_CUANTOS): Avance {
  return { clave: claveActual, mostrando: cuantosMostrar(avance, claveActual, paso) + paso }
}

/** "2.149 productos", o "16 de 2.149 productos" cuando algo filtra. */
export function cuantosHay(
  calzan: number,
  total: number,
  palabras: { singular: string; plural: string },
): string {
  const palabra = (n: number) => (n === 1 ? palabras.singular : palabras.plural)
  if (calzan === total) return `${miles(total)} ${palabra(total)}`
  return `${miles(calzan)} de ${miles(total)} ${palabra(total)}`
}

/** El texto del botón del final: dice cuántas aparecen y cuántas faltan. */
export function textoDeVerMas(tramo: Pick<Tramo<unknown>, 'quedan' | 'siguiente'>): string {
  if (tramo.quedan === 1) return 'Ver el último que queda'
  if (tramo.quedan <= tramo.siguiente) return `Ver los ${miles(tramo.quedan)} que quedan`
  return `Ver ${miles(tramo.siguiente)} más · quedan ${miles(tramo.quedan)}`
}

function miles(n: number): string {
  return conMiles(String(n))
}
