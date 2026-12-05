/**
 * LA CUENTA ENTERA A LA VISTA, AUNQUE LA PANTALLA SEA BAJA (auditoría del
 * 03-11-2026, hallazgos D05 y U11).
 *
 * Cada renglón abierto (nombre, los botones de cantidad de 44 px, el unitario)
 * mide unos 118 px: en la tablet acostada se veían 1 o 2 de 4 productos, y el
 * cajero cobraba sin ver lo que iba en la cuenta. Un repetido o uno que faltó
 * lo pagaba la caja.
 *
 * Cuando los renglones abiertos no caben en la lista, los que no se están
 * tocando se muestran en UNA línea (cantidad, nombre y total, de 44 px para
 * el dedo) y se abren con un toque. El que queda abierto es el último que se
 * agregó, o el que se tocó. Cuando caben todos, todos van abiertos, como
 * siempre.
 */

/** Lo que mide un renglón abierto, con sus botones de cantidad. */
export const ALTO_DEL_RENGLON_ABIERTO_PX = 118

/** Si los renglones abiertos no caben en el alto que tiene la lista. */
export function hayQueCompactar(renglones: number, altoDeLaLista: number): boolean {
  if (renglones <= 1 || altoDeLaLista <= 0) return false
  return renglones * ALTO_DEL_RENGLON_ABIERTO_PX > altoDeLaLista
}

/** Cuál va abierto: el elegido si sigue en la cuenta; si no, el último agregado. */
export function renglonAbierto(ids: readonly string[], elegido: string | null): string | null {
  if (elegido !== null && ids.includes(elegido)) return elegido
  return ids.at(-1) ?? null
}
