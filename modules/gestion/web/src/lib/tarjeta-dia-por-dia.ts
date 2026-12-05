import type { MedioDelDeposito, MedioDelDiaDeTarjeta, TarjetaPorDia } from '../api/caja'
import { clp } from './format'

/**
 * LA TARJETA DÍA POR DÍA, EN PALABRAS DEL MOSTRADOR.
 *
 * Para anotar el depósito de la máquina había que armar el período a mano con
 * "Desde" y "Hasta", y nada decía qué día de ventas con tarjeta ya había
 * llegado al banco. Ahora el servidor dice, día por día y por medio, si llegó,
 * si se espera o si se atrasó; acá se pone en palabras y se arma lo que la
 * ventana de anotar el depósito necesita para venir ya llena.
 */

/** Débito y crédito como se dicen en todo el sistema. */
export const NOMBRE_DEL_MEDIO: Record<MedioDelDeposito, string> = {
  debito: 'Débito',
  credito: 'Crédito',
  ambos: 'Débito y crédito juntos',
}

/** Lo que dice la fila de un medio en un día. */
export function estadoEnPalabras(m: MedioDelDiaDeTarjeta): { texto: string; tono: 'green' | 'gray' | 'red' | 'amber' } {
  if (m.estado === 'llego') {
    return { texto: m.deposito ? `llegó el ${diaCorto(m.deposito.fecha)}` : 'llegó', tono: 'green' }
  }
  // Llegó un depósito, pero con menos plata que lo vendido: no es "llegó".
  if (m.estado === 'incompleto') {
    const falta = m.deposito?.faltante
    return { texto: falta ? `llegó incompleto: faltan ${clp(falta)}` : 'llegó incompleto', tono: 'amber' }
  }
  if (m.estado === 'atrasado') return { texto: 'atrasado', tono: 'red' }
  return { texto: 'por llegar', tono: 'gray' }
}

/** "lun 13-10": el día de la semana ayuda a ubicar el fin de semana. */
export function diaConSemana(dia: string): string {
  const [a, m, d] = dia.split('-').map(Number)
  const fecha = new Date(a, m - 1, d)
  const semana = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][fecha.getDay()]
  return `${semana} ${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}`
}

function diaCorto(dia: string): string {
  const [, m, d] = dia.split('-')
  return `${d}-${m}`
}

/** Lo que se le propone a la ventana del depósito al tocar un día: ese día y ese medio. */
export interface DepositoPropuesto {
  desde: string
  hasta: string
  medio: MedioDelDeposito
  /** Lo vendido que cubre, como referencia. */
  vendido: number
}

/**
 * EL DEPÓSITO QUE SE PROPONE AL TOCAR UN DÍA. Si el mismo día hay débito y
 * crédito sin llegar, se propone el medio que se tocó: la máquina los deposita
 * por separado. El período es solo ese día; si el banco juntó varios, se
 * corre "Hasta" en la ventana.
 */
export function depositoDelDia(
  dia: TarjetaPorDia['dias'][number],
  medio: 'debito' | 'credito',
): DepositoPropuesto | null {
  const delMedio = dia[medio]
  // El incompleto ya tiene un depósito en esos días: otro se pisaría. Se corrige anulando ese.
  if (!delMedio || delMedio.estado === 'llego' || delMedio.estado === 'incompleto') return null
  return { desde: dia.dia, hasta: dia.dia, medio, vendido: delMedio.vendido }
}

/** La línea de arriba de la vista: lo atrasado primero, que es lo que hay que ir a mirar. */
export function resumenDeLaTarjeta(t: TarjetaPorDia): string {
  if (t.dias.length === 0) return 'No hay ventas con tarjeta en las últimas semanas.'
  // Se cuentan DÍAS (un día con débito y crédito atrasados es uno), no medios.
  const dias = t.dias.filter((d) => d.debito?.estado === 'atrasado' || d.credito?.estado === 'atrasado').length
  if (dias > 0) {
    const cuantos = dias === 1 ? 'Un día de ventas con tarjeta no ha llegado' : `${dias} días de ventas con tarjeta no han llegado`
    return `${cuantos} al banco después de ${t.diasHabilesDeEspera} días hábiles. Por llegar: ${clp(t.porLlegar)}.`
  }
  const incompletos = t.dias.filter((d) => d.debito?.estado === 'incompleto' || d.credito?.estado === 'incompleto').length
  if (incompletos > 0) {
    const cuantos = incompletos === 1 ? 'Un día de ventas con tarjeta llegó incompleto' : `${incompletos} días de ventas con tarjeta llegaron incompletos`
    return `${cuantos}: el depósito trajo menos de lo vendido. Por llegar: ${clp(t.porLlegar)}.`
  }
  if (t.porLlegar > 0) return `Todo va a tiempo. Por llegar: ${clp(t.porLlegar)}.`
  return 'Todo lo vendido con tarjeta ya llegó al banco.'
}

/**
 * Lo que se ve como no llegado pero en realidad llegó en un depósito anotado
 * SIN días: si "por cobrar" ya está en cero, no queda nada por llegar.
 */
export function lleganSinUbicar(t: TarjetaPorDia): boolean {
  return t.pendienteDeAbono !== null && t.pendienteDeAbono <= 0 && t.porLlegar > 0
}

const CLAVE_DIAS_HABILES = 'gestio.tarjeta.diasHabiles'

/** Cuántos días hábiles se esperan antes de marcar atrasado, como lo dejó esta persona. Null = lo de siempre. */
export function diasHabilesGuardados(): number | null {
  try {
    const n = Number(localStorage.getItem(CLAVE_DIAS_HABILES))
    return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null
  } catch {
    return null
  }
}

export function guardarDiasHabiles(n: number): void {
  try {
    localStorage.setItem(CLAVE_DIAS_HABILES, String(n))
  } catch {
    // Sin almacenamiento (modo privado) se usa lo de siempre: no es un dato que deba persistir sí o sí.
  }
}
