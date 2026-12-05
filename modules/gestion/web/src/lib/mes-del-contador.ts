import { hoyLocal } from './format'

/**
 * EL MES QUE SE ELIGE, como lo escribe el campo de mes: "2026-10". Por defecto
 * el mes pasado, que es el que el contador pide a principio de mes.
 */
export function mesPasado(hoy: string = hoyLocal()): string {
  const [anio, mes] = hoy.split('-').map(Number)
  return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, '0')}`
}

/** Del primer al último día del mes, como texto de día ("2026-09-01" a "2026-09-30"). */
export function diasDelMes(mes: string): { desde: string; hasta: string } {
  const [anio, numero] = mes.split('-').map(Number)
  const ultimo = new Date(anio, numero, 0).getDate()
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}` }
}
