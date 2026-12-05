import type { Cuenta, DestinoPorMedio } from '../api/caja'
import { cuentaParaMedio, ordenarCuentas } from './cuenta-sugerida'
import { clp, fecha } from './format'

/**
 * ¿LA PAGASTE? AL ANOTAR LA COMPRA.
 *
 * La mayoría de las compras chicas se pagan en el momento: el que trae el pan
 * cobra en efectivo, el distribuidor de bebidas pide transferencia al
 * descargar. Antes eso eran dos pasos (anotar la compra y después buscarla en
 * la lista para tocar "Pagar"), y el segundo se olvidaba: la compra quedaba
 * como deuda y la caja no cuadraba al cerrar.
 *
 * Acá vive la decisión que se puede probar sin la pantalla: desde qué cuentas
 * se ofrece pagar, cuándo vence la que se debe, y qué se le dice al terminar.
 */

/** Lo que se contesta en "¿La pagaste?". */
export type FormaDePagoAlAnotar = 'debo' | 'efectivo' | 'transferencia'

/** El tipo de cuenta del que sale cada medio: el efectivo de una caja, la transferencia de un banco. */
const TIPO_DE_CUENTA: Record<Exclude<FormaDePagoAlAnotar, 'debo'>, string> = {
  efectivo: 'caja',
  transferencia: 'banco',
}

/**
 * DESDE QUÉ CUENTAS SE OFRECE PAGAR, y cuál se propone.
 *
 * Solo las del tipo que corresponde: el efectivo sale de una caja y la
 * transferencia de un banco. "Transbank por cobrar" o una billetera nunca se
 * ofrecen para pagarle al proveedor. La propuesta es la de siempre
 * (`cuentaParaMedio`, la que el negocio configuró para ese medio), dentro de
 * esas.
 */
export function cuentasParaPagarAlAnotar(
  cuentas: readonly Cuenta[],
  destinos: DestinoPorMedio[] | null | undefined,
  forma: FormaDePagoAlAnotar,
): { opciones: Cuenta[]; sugerida: Cuenta | null } {
  if (forma === 'debo') return { opciones: [], sugerida: null }
  const opciones = ordenarCuentas(cuentas.filter((c) => c.activa && c.tipo === TIPO_DE_CUENTA[forma]))
  return { opciones, sugerida: cuentaParaMedio(opciones, destinos, forma, 'sale') }
}

/** Los días que se dan por defecto para pagar la que se debe. */
export const DIAS_PARA_PAGAR = 30

/** AAAA-MM-DD más tantos días, sin que la hora ni el horario de verano lo corran. */
export function sumarDias(dia: string, dias: number): string {
  // El campo de fecha borrado da '': sin fecha de partida no hay vencimiento.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return ''
  const [a, m, d] = dia.split('-').map(Number)
  const f = new Date(Date.UTC(a, m - 1, d + dias))
  return f.toISOString().slice(0, 10)
}

/**
 * CUÁNDO VENCE LA QUE SE DEBE: a los treinta días de la fecha del papel, que
 * es lo que da casi todo distribuidor. Sin fecha anotada la compra no aparece
 * en "vence esta semana" de Proveedores, y la deuda se descubre cuando llama
 * el cobrador. Se cambia con "cambiar".
 */
export function vencimientoPorDefecto(fechaDelPapel: string): string {
  return sumarDias(fechaDelPapel, DIAS_PARA_PAGAR)
}

/** "Vence el 24-11-2026, en 30 días": lo que se lee debajo de "La debo". */
export function textoDelVencimiento(vence: string, hoy: string): string {
  if (vence === '') return 'Sin fecha para pagarla'
  const dias = Math.round((Date.parse(`${vence}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000)
  if (dias === 0) return 'Vence hoy'
  if (dias < 0) return `Vencida el ${fecha(vence)}, hace ${-dias} ${dias === -1 ? 'día' : 'días'}`
  return `Vence el ${fecha(vence)}, en ${dias} ${dias === 1 ? 'día' : 'días'}`
}

/**
 * LO QUE SE DICE AL TERMINAR.
 *
 * Si el pago falló, la compra IGUAL quedó anotada (la mercadería entró y la
 * deuda es real): se dice clarito que falta pagarla, para que nadie la vuelva
 * a anotar creyendo que no se guardó.
 */
export function avisoAlAnotar(input: {
  acuse: { entraron: number; lineas: number } | null
  forma: FormaDePagoAlAnotar
  pago: { ok: true; total: number } | { ok: false; motivo: string } | null
}): { texto: string; tono: 'ok' | 'error' } {
  const entro =
    input.acuse === null ? 'Compra anotada.' : `Compra anotada. Entraron al stock ${input.acuse.entraron} de ${input.acuse.lineas} renglones.`
  if (input.forma === 'debo' || input.pago === null) return { texto: entro, tono: 'ok' }
  if (input.pago.ok) {
    const como = input.forma === 'efectivo' ? 'en efectivo' : 'por transferencia'
    return { texto: `${entro} Pagada ${como}: ${clp(input.pago.total)}.`, tono: 'ok' }
  }
  return {
    texto: `${entro} Pero el pago no se pudo anotar: ${sinPuntoFinal(input.pago.motivo)}. La compra quedó como deuda: págala desde la lista.`,
    tono: 'error',
  }
}

/** El motivo del servidor suele traer su punto: sin él, se puede seguir la frase. */
export function sinPuntoFinal(texto: string): string {
  return texto.trim().replace(/[.\s]+$/, '')
}
