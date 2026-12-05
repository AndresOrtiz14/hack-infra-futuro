import { digitosDePesos, soloCifras, teclearPesos, type Tecleado } from './numero-escrito'

/**
 * EL DESCUENTO DEL RENGLÓN SE ESCRIBE EN PESOS O CON "%" (#8 de la lista del
 * 29-11-2026).
 *
 * El campo era solo de pesos y botaba el "%": la cajera escribía "10%" creyendo
 * que rebajaba el diez por ciento y el sistema rebajaba diez pesos. Ahora el
 * "%" se queda escrito y el descuento se calcula sobre lo que vale el renglón.
 */

/** La tecleada: con "%", lo escrito queda con su "%" a la vista y se entrega así; sin él, como pesos. */
export function teclearDescuento(escrito: string): Tecleado {
  if (!escrito.includes('%')) return teclearPesos(escrito)
  const cifras = soloCifras(escrito)
  return { texto: `${cifras}%`, valor: cifras === '' ? '' : `${cifras}%` }
}

/** El porcentaje escrito ("10%", "12,5%"), o `null` si no es un porcentaje que se entienda. */
export function porcentajeEscrito(escrito: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*%\s*$/.exec(escrito)
  if (m === null) return null
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Cuántos pesos rebaja lo escrito en un renglón que vale `bruto`: "10%" es el
 * diez por ciento de lo que vale, redondeado al peso; "1.500" son mil
 * quinientos. Nunca menos que cero ni más que lo que vale el renglón.
 */
export function pesosDelDescuento(escrito: string, bruto: number): number {
  const porcentaje = porcentajeEscrito(escrito)
  const pesos = porcentaje !== null ? Math.round((bruto * porcentaje) / 100) : Number(digitosDePesos(escrito)) || 0
  return Math.max(0, Math.min(bruto, pesos))
}
