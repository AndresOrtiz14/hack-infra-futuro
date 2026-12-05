/**
 * LOS PERÍODOS DEL RESUMEN, EN EL ORDEN DEL CALENDARIO (pedido del 04-11-2026).
 *
 * La semana va de lunes a domingo, el mes del 1 al último día, el semestre de
 * enero a junio o de julio a diciembre y el año de enero a diciembre: los que
 * están en curso. Antes eran los últimos 7 o 30 días y los últimos 6 o 12 meses
 * corridos, y el gráfico empezaba en cualquier parte ("jue, vie… hoy").
 *
 * Lo que todavía no llega va con su nombre pero sin dato: un cero ahí diría que
 * no se vendió nada, cuando el día o el mes no ha empezado.
 */

/** Lunes primero, como la semana de trabajo en Chile. */
const NOMBRES = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'] as const

export interface DiaDeLaSemana {
  /** El día, a la medianoche. */
  fecha: Date
  /** "lun", "mar"… o "hoy". */
  label: string
  esHoy: boolean
  /** Todavía no llega: no tiene ventas que mostrar. */
  futuro: boolean
}

/** Los siete días de la semana de `hoy`, de lunes a domingo. `hoy` es el día del negocio. */
export function semanaDeLunesADomingo(hoy: Date): DiaDeLaSemana[] {
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const desdeElLunes = (base.getDay() + 6) % 7 // lunes 0 … domingo 6
  return NOMBRES.map((nombre, i) => {
    const fecha = new Date(base)
    fecha.setDate(base.getDate() - desdeElLunes + i)
    const esHoy = i === desdeElLunes
    return { fecha, label: esHoy ? 'hoy' : nombre, esHoy, futuro: i > desdeElLunes }
  })
}

export interface MesDelAnio {
  /** El primer día del mes. */
  fecha: Date
  /** "ene.", "feb."… como los escribe el calendario en Chile. */
  label: string
  esEste: boolean
  /** Todavía no llega: no tiene ventas que mostrar. */
  futuro: boolean
}

/** Los doce meses del año de `hoy`, de enero a diciembre. El mes de hoy conserva su nombre. */
export function mesesDeEneroADiciembre(hoy: Date): MesDelAnio[] {
  const anio = hoy.getFullYear()
  const este = hoy.getMonth()
  return Array.from({ length: 12 }, (_, m) => {
    const fecha = new Date(anio, m, 1)
    return {
      fecha,
      label: fecha.toLocaleDateString('es-CL', { month: 'short' }),
      esEste: m === este,
      futuro: m > este,
    }
  })
}

export interface DiaDelMes {
  /** El día, a la medianoche. */
  fecha: Date
  /** El número del día, o "hoy". */
  label: string
  /** Si se escribe su número: el 1, cada cinco días y hoy. Con treinta, todos juntos no se leen. */
  conLabel: boolean
  esHoy: boolean
  /** Todavía no llega: no tiene ventas que mostrar. */
  futuro: boolean
}

/** Los días del mes de `hoy`, del 1 al último. `hoy` es el día del negocio. */
export function diasDelMes(hoy: Date): DiaDelMes[] {
  const anio = hoy.getFullYear()
  const mes = hoy.getMonth()
  const ultimo = new Date(anio, mes + 1, 0).getDate()
  const diaDeHoy = hoy.getDate()
  return Array.from({ length: ultimo }, (_, i) => {
    const dia = i + 1
    const esHoy = dia === diaDeHoy
    // El número de al lado de "hoy" se calla: pegados, se pisan.
    const marcado = dia === 1 || dia % 5 === 0
    return {
      fecha: new Date(anio, mes, dia),
      label: esHoy ? 'hoy' : String(dia),
      conLabel: esHoy || (marcado && Math.abs(dia - diaDeHoy) > 1),
      esHoy,
      futuro: dia > diaDeHoy,
    }
  })
}

/** Los seis meses del semestre de `hoy`: de enero a junio, o de julio a diciembre. */
export function mesesDelSemestre(hoy: Date): MesDelAnio[] {
  const desde = hoy.getMonth() < 6 ? 0 : 6
  return mesesDeEneroADiciembre(hoy).slice(desde, desde + 6)
}

export type PeriodoDelResumen = 'semana' | 'mes' | 'semestre' | 'anual'

/**
 * Desde cuándo cuenta el período, a la medianoche: el lunes, el 1 del mes, el 1
 * de enero o de julio, el 1 de enero. Para que "Lo más vendido" mire lo mismo
 * que el gráfico.
 */
export function inicioDelPeriodo(periodo: PeriodoDelResumen, hoy: Date): Date {
  const anio = hoy.getFullYear()
  const mes = hoy.getMonth()
  if (periodo === 'semana') return semanaDeLunesADomingo(hoy)[0].fecha
  if (periodo === 'mes') return new Date(anio, mes, 1)
  if (periodo === 'semestre') return new Date(anio, mes < 6 ? 0 : 6, 1)
  return new Date(anio, 0, 1)
}
