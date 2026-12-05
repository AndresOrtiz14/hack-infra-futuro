import type { Termino } from './terminologia'

/**
 * LAS PALABRAS DEL RUBRO CON SU GÉNERO.
 *
 * El negocio puede renombrar sus sustantivos ("Guía de despacho", "Reparto",
 * "Pedido") y las pantallas los metían en frases con el artículo fijo: salía
 * "+ Nuevo guía de despacho" y "Esta reparto". El género se saca de la primera
 * palabra, que es el sustantivo que manda ("guía de despacho" es femenino por
 * "guía"): termina en a, en -ión o en -dad, es femenino. Alcanza para todas las
 * palabras que traen los rubros; si un negocio escribe una rara, se corrige acá.
 */
const MASCULINOS_EN_A = new Set(['día', 'dia', 'mapa', 'sistema', 'problema', 'tema', 'programa'])

export function esFemenino(t: Termino): boolean {
  const primera = t.min.trim().split(/\s+/)[0] ?? ''
  if (MASCULINOS_EN_A.has(primera)) return false
  return /(a|ión|ion|dad)$/.test(primera)
}

/** "Nuevo producto", "Nueva guía de despacho". */
export function nuevo(t: Termino): string {
  return `${esFemenino(t) ? 'Nueva' : 'Nuevo'} ${t.min}`
}

/** "Este reparto", "Esta guía de despacho". */
export function este(t: Termino): string {
  return `${esFemenino(t) ? 'Esta' : 'Este'} ${t.min}`
}

/** "del cliente", "de la guía". */
export function del(t: Termino): string {
  return `${esFemenino(t) ? 'de la' : 'del'} ${t.min}`
}

/** "un producto", "una guía". */
export function un(t: Termino): string {
  return `${esFemenino(t) ? 'una' : 'un'} ${t.min}`
}

/** La palabra que concuerda: `segunGenero(t, 'emitidos', 'emitidas')`. */
export function segunGenero(t: Termino, masculino: string, femenino: string): string {
  return esFemenino(t) ? femenino : masculino
}
