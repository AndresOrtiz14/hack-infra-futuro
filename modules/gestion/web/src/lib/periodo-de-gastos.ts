import { fechaLocal } from './format'

/**
 * EL PERÍODO DE LA LISTA DE GASTOS.
 *
 * Solo había "Este mes" o "Todo": para mirar septiembre había que bajar todo el
 * historial y buscar a ojo. Ahora se elige el mes y el servidor manda solo
 * ese (con uno anterior que no filtra, la pantalla filtra igual).
 */

const NOMBRES_DE_MES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** 'AAAA-MM' de una fecha local. */
function mesDe(f: Date): string {
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`
}

/** Los últimos `cuantos` meses, del actual hacia atrás, con su nombre ("Este mes", "septiembre 2026"). */
export function mesesParaElegir(hoy: Date = new Date(), cuantos = 12): Array<{ valor: string; nombre: string }> {
  return Array.from({ length: cuantos }, (_, i) => {
    const f = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1)
    return { valor: mesDe(f), nombre: i === 0 ? 'Este mes' : `${NOMBRES_DE_MES[f.getMonth()]} ${f.getFullYear()}` }
  })
}

/** El primer y el último día del mes 'AAAA-MM', para pedirle al servidor. */
export function rangoDelMes(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split('-').map(Number)
  const ultimo = new Date(a, m, 0).getDate()
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}` }
}

/** El día local 'AAAA-MM-DD' de la fecha de un gasto ('AAAA-MM-DD' o ISO con hora). */
function diaLocal(fechaDelGasto: string): string {
  const f = fechaLocal(fechaDelGasto)
  return `${mesDe(f)}-${String(f.getDate()).padStart(2, '0')}`
}

/** ¿El gasto es de ese mes? */
export function esDelMes(fechaDelGasto: string, mes: string): boolean {
  return diaLocal(fechaDelGasto).slice(0, 7) === mes
}

/** ¿El día del gasto es anterior a hoy? Anularlo pide la clave de un administrador. */
export function esDeOtroDia(fechaDelGasto: string, hoy: string): boolean {
  return diaLocal(fechaDelGasto) < hoy
}

/**
 * ¿EL SERVIDOR PIDE LA CLAVE PARA ANULAR ESTE GASTO DE HOY? Pasa cuando lo
 * anotó otra persona o cuando su caja ya se cerró contando. Devuelve lo que
 * dice el servidor (por qué hace falta), para mostrarlo en la ventana de la
 * clave; `null` si el error es otro. Un servidor anterior nunca lo pide.
 */
export function motivoParaPedirLaClave(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const { codigo, message } = error as { codigo?: unknown; message?: unknown }
  return codigo === 'CLAVE_PARA_ANULAR_GASTO' && typeof message === 'string' ? message : null
}
