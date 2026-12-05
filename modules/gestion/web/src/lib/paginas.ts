import { conMiles } from './format'
import { cuantosHay } from './de-a-poco'

/**
 * LAS LISTAS QUE PIDE EL SERVIDOR DE A UNA PÁGINA (26-11-2026).
 *
 * Productos se bajaba el catálogo entero y lo dibujaba de a 50 con "Ver más"
 * (ver `lib/de-a-poco`). Con veinte mil productos lo que pesa ya no es
 * dibujarlos sino traerlos, así que ahora el servidor manda solo la página que
 * se mira, y la búsqueda la hace él.
 *
 * Con la lista partida en el servidor no hay "Ver más" que sume filas: hay
 * páginas, con su número, y el número va en la dirección para que recargar o
 * volver desde una ficha deje a la persona donde estaba.
 */

/** Un hueco en la fila de números: "1 … 7 8 9 … 43". */
export const HUECO = '…' as const

/**
 * QUÉ NÚMEROS SE MUESTRAN.
 *
 * Siempre la primera y la última, la actual y una a cada lado; lo demás se
 * resume en un hueco. Cerca de una punta van cinco seguidas, así la fila
 * tiene siempre siete lugares y los botones no se corren bajo el dedo al
 * avanzar. Con siete páginas o menos, todas.
 */
export function numerosDePagina(actual: number, paginas: number): Array<number | typeof HUECO> {
  if (paginas <= 7) return Array.from({ length: Math.max(paginas, 1) }, (_, i) => i + 1)
  const pagina = Math.min(Math.max(actual, 1), paginas)
  if (pagina <= 4) return [1, 2, 3, 4, 5, HUECO, paginas]
  if (pagina >= paginas - 3) return [1, HUECO, paginas - 4, paginas - 3, paginas - 2, paginas - 1, paginas]
  return [1, HUECO, pagina - 1, pagina, pagina + 1, HUECO, paginas]
}

/**
 * CUÁLES SE ESTÁN VIENDO, ARRIBA DE LA LISTA.
 *
 * `calzan` son los que dejó la búsqueda; `total`, los de la pestaña sin buscar.
 * Con todo en una página dice lo mismo que decía la lista de a 50 ("16
 * productos", "12 de 2.149 productos"). Con varias, cuáles se ven: "51 a 100
 * de 2.149 productos", y si se está buscando, también de cuántos.
 */
export function rangoDeLaPagina(
  pagina: number,
  porPagina: number,
  calzan: number,
  palabras: { singular: string; plural: string },
  total = calzan,
): string {
  if (calzan <= porPagina) return cuantosHay(calzan, total, palabras)
  const palabra = calzan === 1 ? palabras.singular : palabras.plural
  const desde = (pagina - 1) * porPagina + 1
  const hasta = Math.min(pagina * porPagina, calzan)
  const rango = `${miles(desde)} a ${miles(hasta)} de ${miles(calzan)} ${palabra}`
  return calzan === total ? rango : `${rango} · ${miles(total)} en total`
}

function miles(n: number): string {
  return conMiles(String(n))
}

/** La página escrita en la dirección. Lo que no sea un entero positivo es la primera. */
export function paginaDeLaDireccion(valor: string | null): number {
  const n = Number(valor)
  return Number.isInteger(n) && n >= 1 ? n : 1
}
