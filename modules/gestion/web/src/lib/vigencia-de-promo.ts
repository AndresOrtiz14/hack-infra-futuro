import { fecha } from './format'

/**
 * CUÁNDO CORRE UNA PROMOCIÓN, DICHO EN CHILENO.
 *
 * La lista mostraba las fechas tal como vienen del servidor: "desde siempre a
 * 2026-09-18". Ahora: "hasta el 18-09-2026", "desde el 01-10-2026", o "del
 * 01-10-2026 al 15-10-2026".
 */
export function vigenciaDePromo(desde: string | null, hasta: string | null): string {
  if (desde === null && hasta === null) return 'Siempre'
  if (desde === null) return `hasta el ${fecha(hasta!)}`
  if (hasta === null) return `desde el ${fecha(desde)}`
  return `del ${fecha(desde)} al ${fecha(hasta)}`
}
