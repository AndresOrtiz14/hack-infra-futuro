/**
 * EL DÍA DEL NEGOCIO, que no siempre es el del calendario (24-10-2026).
 *
 * Una botillería que cierra a las 2 sigue en la noche del viernes aunque el
 * reloj ya diga sábado. Cada negocio elige en Configuración a qué hora termina
 * su día (por defecto las 00:00, el calendario de siempre). Con las 05:00, lo
 * vendido a la 01:30 del sábado es del viernes en el Resumen, Reportes, el
 * Excel y Mis ventas. Lo del SII y la caja no cambian: van por la fecha de
 * emisión y por el turno.
 *
 * Todo se hace corriendo el reloj: se le restan al instante los minutos del
 * corte, y la fecha que queda es el día del negocio. En hora local, como el
 * resto de las pantallas (el negocio está en Chile).
 */

/** Las horas que se ofrecen: de la medianoche a las 08:00. */
export const HORAS_DE_FIN_DEL_DIA = ['00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00', '08:00'] as const

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/

/** Minutos después de la medianoche en que termina el día. Sin hora (un servidor de antes), 0. */
export function minutosDelCorte(hora: string | null | undefined): number {
  const m = HORA.exec(hora ?? '')
  if (!m) return 0
  const minutos = Number(m[1]) * 60 + Number(m[2])
  return minutos <= 12 * 60 ? minutos : 0
}

/** El instante corrido: su fecha (en hora local) es el día del negocio. */
export function alDiaDelNegocio(instante: Date, hora: string | null | undefined): Date {
  return new Date(instante.getTime() - minutosDelCorte(hora) * 60_000)
}

/** Si dos instantes caen en el mismo día del negocio. */
export function mismoDiaDelNegocio(a: Date, b: Date, hora: string | null | undefined): boolean {
  const x = alDiaDelNegocio(a, hora)
  const y = alDiaDelNegocio(b, hora)
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
}

/** Cómo se lee la hora en la pantalla. */
export function finDelDiaEnPalabras(hora: string | null | undefined): string {
  const minutos = minutosDelCorte(hora)
  if (minutos === 0) return 'a medianoche, como el calendario'
  const hh = String(Math.floor(minutos / 60)).padStart(2, '0')
  const mm = String(minutos % 60).padStart(2, '0')
  return `a las ${hh}:${mm} de la mañana siguiente`
}
