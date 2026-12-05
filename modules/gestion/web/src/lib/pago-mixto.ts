/**
 * "PAGA CON DOS": parte en efectivo y parte con tarjeta.
 *
 * El cliente que trae $5.000 en efectivo para una cuenta de $12.000 paga el
 * resto con débito. Sin esto el cajero cobraba todo con un medio y la caja no
 * cuadraba: el arqueo del efectivo daba de menos y el de Transbank de más. Cada
 * parte entra a la caja de SU medio, como un cobro aparte contra la misma venta.
 *
 * Lo que se reparte es el total de la venta.
 *
 * LA PARTE EN EFECTIVO SE REDONDEA Y DA VUELTO, como cuando paga todo en
 * efectivo (ver `lib/efectivo`): no circulan monedas de $1 ni de $5, así que
 * $2.347 en efectivo se cobran $2.350, y el que pasa un billete de $5.000 se
 * lleva su vuelto. Las partes suman el total EXACTO, que es lo que se imputa
 * a la venta; la diferencia de monedas va aparte a la caja, como siempre.
 */
import { redondearAEfectivo, vueltoEnEfectivo } from './efectivo'

export interface ParteDelPago {
  /** Los pesos en dígitos, como los entrega el campo de plata. */
  monto: string
  medioPago: 'efectivo' | 'debito' | 'credito' | 'transferencia'
}

export const MEDIOS_DEL_PAGO_EN_PARTES: ReadonlyArray<ParteDelPago['medioPago']> = [
  'efectivo',
  'debito',
  'credito',
  'transferencia',
]

export type PagoEnPartes =
  | { ok: true; cobros: Array<{ medioPago: ParteDelPago['medioPago']; monto: number }> }
  | { ok: false; motivo: string }

/**
 * Lo que se cobra con cada medio, o por qué todavía no se puede. Las partes
 * tienen que sumar EXACTO el total: de más sería cobrarle de más, y de menos
 * dejaría la venta con saldo.
 */
export function pagoEnPartes(partes: readonly ParteDelPago[], total: number): PagoEnPartes {
  const cobros = partes
    .map((p) => ({ medioPago: p.medioPago, monto: Math.round(Number(p.monto || 0)) }))
    .filter((c) => c.monto > 0)
  if (cobros.length < 2) return { ok: false, motivo: 'Escribe cuánto paga con cada medio.' }
  const suma = cobros.reduce((s, c) => s + c.monto, 0)
  if (suma < total) return { ok: false, motivo: `Faltan ${pesos(total - suma)} para llegar al total.` }
  if (suma > total) return { ok: false, motivo: `Las partes suman ${pesos(suma - total)} más que el total.` }
  return { ok: true, cobros }
}

/** La parte en efectivo de un pago en partes, con su redondeo y su vuelto. */
export interface EfectivoDelPago {
  /** Lo que se imputa a la venta con efectivo, exacto. */
  exacto: number
  /** Lo que el cliente paga de verdad en monedas y billetes. */
  aCobrar: number
  /** Lo que el redondeo le suma (positivo) o le saca (negativo) al cajón. */
  redondeo: number
  /** El vuelto si escribió con cuánto paga, `null` si no o si no alcanza. */
  vuelto: number | null
}

/** `null` si ninguna parte va en efectivo. */
export function efectivoDelPago(
  cobros: ReadonlyArray<{ medioPago: ParteDelPago['medioPago']; monto: number }>,
  paga: number | null | undefined,
): EfectivoDelPago | null {
  const exacto = cobros.filter((c) => c.medioPago === 'efectivo').reduce((s, c) => s + c.monto, 0)
  if (exacto <= 0) return null
  const aCobrar = redondearAEfectivo(exacto)
  return { exacto, aCobrar, redondeo: aCobrar - exacto, vuelto: vueltoEnEfectivo(paga, exacto) }
}

/** Lo que pone la segunda parte cuando se escribe la primera: lo que falta. */
export function loQueFalta(primera: string, total: number): string {
  const resto = total - Math.round(Number(primera || 0))
  return resto > 0 ? String(resto) : ''
}

const NOMBRES: Record<ParteDelPago['medioPago'], string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
}

export function nombreDelMedio(medio: ParteDelPago['medioPago']): string {
  return NOMBRES[medio]
}

/**
 * Para el papel: "Efectivo $5.000 · Débito $7.000". Con redondeo, la parte en
 * efectivo dice lo que se pagó en monedas ("Efectivo $2.350 (redondeo +$3)"),
 * y si escribió con cuánto paga, el vuelto al final.
 */
export function textoDelPagoEnPartes(
  cobros: ReadonlyArray<{ medioPago: ParteDelPago['medioPago']; monto: number }>,
  paga?: number | null,
): string {
  const efectivo = efectivoDelPago(cobros, paga)
  let redondeoPendiente = efectivo?.redondeo ?? 0
  const partes = cobros.map((c) => {
    if (c.medioPago !== 'efectivo' || redondeoPendiente === 0) return `${NOMBRES[c.medioPago]} ${pesos(c.monto)}`
    // El redondeo lo lleva la primera parte en efectivo (dos en efectivo no tiene sentido, pero no se rompe).
    const r = redondeoPendiente
    redondeoPendiente = 0
    return `${NOMBRES[c.medioPago]} ${pesos(c.monto + r)} (redondeo ${r > 0 ? '+' : '-'}${pesos(Math.abs(r))})`
  })
  if (efectivo?.vuelto != null && paga != null) partes.push(`Paga con ${pesos(paga)}`, `Vuelto ${pesos(efectivo.vuelto)}`)
  return partes.join(' · ')
}

function pesos(n: number): string {
  return `$${Math.round(n).toLocaleString('es-CL')}`
}

/**
 * CUANDO LAS PROMOCIONES CAMBIAN EL TOTAL (24-10-2026). El servidor aplica las
 * promos y puede dejar la venta en otro total que el de la pantalla. Las partes
 * estaban repartidas sobre el de la pantalla, así que la segunda quedaba
 * imputando de más y el servidor la rechazaba para siempre: la venta quedaba
 * con un cobro a medias. Ahora el total que se reparte es el del servidor
 * mientras la cuenta no cambie (`totalParaRepartir`), las partes se vuelven a
 * pedir sobre él (`repartirDeNuevo`) y no se cobra nada si no suman exacto
 * (`lasPartesSuman`).
 */
export function totalParaRepartir(
  pantalla: number,
  delServidor: { pantalla: number; servidor: number } | null,
): number {
  return delServidor !== null && delServidor.pantalla === pantalla ? delServidor.servidor : pantalla
}

/** Las mismas partes y medios, con el total nuevo entero en la última para que el cajero lo vuelva a repartir. */
export function repartirDeNuevo(partes: readonly ParteDelPago[], total: number): ParteDelPago[] {
  return partes.map((p, i) => ({ ...p, monto: i === partes.length - 1 ? String(total) : '' }))
}

/** ¿Las partes suman exacto lo que se va a cobrar? */
export function lasPartesSuman(cobros: ReadonlyArray<{ monto: number }>, total: number): boolean {
  return cobros.reduce((s, c) => s + c.monto, 0) === total
}
