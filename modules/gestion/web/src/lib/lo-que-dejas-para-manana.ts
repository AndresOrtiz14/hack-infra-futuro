import { clp } from './format'

/**
 * CUÁNTO SE DEJA EN EL CAJÓN PARA MAÑANA (auditoría del 03-11-2026, U07).
 *
 * El cierre no lo preguntaba. El almacenero cerraba contando $39.700, se
 * llevaba la venta a la casa y dejaba los $20.000 de sencillo de siempre; al
 * abrir al otro día la caja esperaba los $39.700 y salía en rojo un faltante
 * que no era tal. Para que no saliera había que hacer antes un "Sacar plata"
 * que nadie pedía. Ahora el cierre pregunta cuánto queda, y el servidor anota
 * solo lo demás como "Retiro al cerrar la caja".
 */

/**
 * Lo que se propone dejar. Primero el fondo fijo (es justamente "con cuánto
 * queda el cajón al cerrar"); si no hay, con cuánto se abrió este turno, que
 * es lo que se dejó la vez anterior; y si tampoco se sabe, lo contado entero
 * (no se retira nada, como antes).
 *
 * Nunca más que lo contado: el que vendió poco y sacó plata en el día no
 * puede dejar el sencillo entero, y proponérselo sería proponerle un error.
 */
export function montoParaDejarPropuesto(input: {
  /** Lo contado en el cajón; null mientras no se escribe. */
  contado: number | null
  /** El fondo fijo de la caja; null si el negocio no lo usa. */
  fondoFijo: number | null
  /** Con cuánto se abrió el turno que se está cerrando; null si no se sabe. */
  conCuantoSeAbrio: number | null
}): number | null {
  const deSiempre = input.fondoFijo ?? input.conCuantoSeAbrio
  if (input.contado === null) return deSiempre
  if (deSiempre === null) return input.contado
  return Math.min(deSiempre, input.contado)
}

export const NO_PUEDES_DEJAR_MAS = 'No puedes dejar más de lo que contaste'

/**
 * Lo que se lleva y si se puede cerrar. Con el campo en blanco queda todo en
 * el cajón (como antes de la pregunta): no se retira nada.
 */
export function loQueTeLlevas(
  contado: number | null,
  deja: number | null,
): { dejaEnCajon: number | null; teLlevas: number | null; error: string | null; sePuedeCerrar: boolean } {
  if (contado === null) return { dejaEnCajon: null, teLlevas: null, error: null, sePuedeCerrar: false }
  const dejaEnCajon = deja ?? contado
  if (dejaEnCajon > contado) return { dejaEnCajon, teLlevas: null, error: NO_PUEDES_DEJAR_MAS, sePuedeCerrar: false }
  return { dejaEnCajon, teLlevas: contado - dejaEnCajon, error: null, sePuedeCerrar: true }
}

/** La línea de debajo del campo. */
export function lineaDeLoQueTeLlevas(teLlevas: number): string {
  return teLlevas > 0 ? `Te llevas ${clp(teLlevas)}` : 'No te llevas nada: queda todo en el cajón'
}

/** La referencia con que el servidor anota el retiro del cierre (una por cierre). */
export function referenciaDelRetiroAlCerrar(cierreId: string): string {
  return `retiro-al-cerrar:${cierreId}`
}

/**
 * Lo que se llevó al cerrar ese cierre, desde el kardex. El papel del cierre
 * no lo trae (el retiro se anota recién cerrado, fuera del turno), y sin
 * restarlo la apertura de mañana proponía lo contado y no lo que quedó.
 */
export function seLlevoAlCerrar(
  cierre: { id: string } | null,
  movimientos: readonly { referenciaId: string | null; delta: number | null }[],
): number {
  if (!cierre) return 0
  const referencia = referenciaDelRetiroAlCerrar(cierre.id)
  return movimientos.filter((m) => m.referenciaId === referencia).reduce((suma, m) => suma - (m.delta ?? 0), 0)
}
