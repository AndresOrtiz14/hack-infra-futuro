/**
 * Los rangos de fecha que ofrecen las pantallas, traducidos a un par de fechas
 * que el backend entiende.
 *
 * POR QUÉ: antes cada pantalla se traía TODAS las ventas y filtraba en el
 * navegador. Ahora el rango viaja en la consulta, así que hay un solo lugar
 * donde se decide qué significa "semana" — y significa lo mismo en el listado,
 * en el resumen y en el cierre de caja.
 *
 * Siempre en hora LOCAL: el negocio cierra a las 21:00 de Chile, no de UTC.
 */
import { alDiaDelNegocio, minutosDelCorte } from './dia-del-negocio'

export type Rango = 'hoy' | 'ayer' | 'semana' | 'mes' | 'semestre' | 'anio' | 'todo'

export interface Ventana {
  /** ISO 8601, inclusive. `undefined` = desde siempre. */
  desde?: string
  /** ISO 8601, inclusive. `undefined` = hasta ahora. */
  hasta?: string
}

function inicioDelDia(d: Date): Date {
  const r = new Date(d)
  r.setHours(0, 0, 0, 0)
  return r
}

function finDelDia(d: Date): Date {
  const r = new Date(d)
  r.setHours(23, 59, 59, 999)
  return r
}

/**
 * Con la hora en que termina el día del negocio (24-10-2026): con las 05:00,
 * "hoy" a la 01:30 del sábado sigue siendo el viernes, y va de las 05:00 del
 * viernes a las 04:59 del sábado. Sin hora, el calendario de siempre.
 */
export function ventanaDe(rango: Rango, ahora = new Date(), finDelDia?: string | null): Ventana {
  const corte = minutosDelCorte(finDelDia) * 60_000
  if (corte === 0) return ventanaDelCalendario(rango, ahora)
  const v = ventanaDelCalendario(rango, new Date(ahora.getTime() - corte))
  const correr = (iso?: string) => (iso === undefined ? undefined : new Date(new Date(iso).getTime() + corte).toISOString())
  return v.desde === undefined && v.hasta === undefined ? v : { desde: correr(v.desde), hasta: correr(v.hasta) }
}

function ventanaDelCalendario(rango: Rango, ahora: Date): Ventana {
  if (rango === 'todo') return {}

  if (rango === 'hoy') {
    return { desde: inicioDelDia(ahora).toISOString(), hasta: finDelDia(ahora).toISOString() }
  }
  if (rango === 'ayer') {
    const ayer = new Date(ahora)
    ayer.setDate(ayer.getDate() - 1)
    // Con `hasta`, para que "Ayer" no muestre también lo de hoy.
    return { desde: inicioDelDia(ayer).toISOString(), hasta: finDelDia(ayer).toISOString() }
  }

  const desde = new Date(ahora)
  if (rango === 'semana') desde.setDate(desde.getDate() - 6)
  else if (rango === 'mes') desde.setDate(desde.getDate() - 29)
  else if (rango === 'semestre') desde.setMonth(desde.getMonth() - 6)
  else desde.setFullYear(desde.getFullYear() - 1)
  return { desde: inicioDelDia(desde).toISOString() }
}

/** 'AAAA-MM-DD' de un día, en la hora de acá. */
function diaLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * EL RANGO COMO DÍAS (19-10-2026), para bajar las ventas a Excel: el servidor
 * recibe los días ('AAAA-MM-DD', los dos incluidos) y los pasa a su hora sin
 * correrlos. Los mismos días que muestra la pantalla; "Todo" es el último año,
 * que es lo que se baja de una vez.
 */
export function diasDe(rango: Rango, ahora = new Date(), finDelDia?: string | null): { desde: string; hasta: string } {
  // El servidor corta cada día con la hora del negocio; acá solo hay que saber
  // qué día es "hoy": a la 01:30 con el día terminando a las 05:00, es ayer.
  ahora = alDiaDelNegocio(ahora, finDelDia)
  const hoy = diaLocal(ahora)
  if (rango === 'hoy') return { desde: hoy, hasta: hoy }
  if (rango === 'ayer') {
    const ayer = new Date(ahora)
    ayer.setDate(ayer.getDate() - 1)
    return { desde: diaLocal(ayer), hasta: diaLocal(ayer) }
  }
  const desde = new Date(ahora)
  if (rango === 'semana') desde.setDate(desde.getDate() - 6)
  else if (rango === 'mes') desde.setDate(desde.getDate() - 29)
  else if (rango === 'semestre') desde.setMonth(desde.getMonth() - 6)
  else desde.setFullYear(desde.getFullYear() - 1)
  return { desde: diaLocal(desde), hasta: hoy }
}
