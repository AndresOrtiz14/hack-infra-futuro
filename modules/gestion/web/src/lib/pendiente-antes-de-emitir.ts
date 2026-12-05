import type { CobroPendiente } from './cobros-pendientes'
import { clp } from './format'

/**
 * EL COBRO PENDIENTE SE ANOTA ANTES DE EMITIR (revisión del 28-11-2026, A1).
 *
 * El mostrador emite la venta y la cobra en dos pedidos. El pendiente se
 * anotaba recién después de que la emisión contestaba, así que si la boleta
 * salía pero la respuesta se perdía (el wifi se corta justo ahí), no quedaba
 * nada anotado. Si el cliente agregaba algo o el cajero vaciaba la cuenta,
 * salía otra venta y la primera quedaba emitida ante el SII, con el stock
 * descontado, sin cobro y sin aviso.
 *
 * Por eso se anota antes. Son las MISMAS anotaciones que hace el cobro después
 * de emitir (misma venta, misma parte, misma clave de intento), así que el
 * cobro las reemplaza y las borra cuando entra. Si el servidor rechaza la
 * emisión, la venta no salió y el pendiente se borra.
 */
export function pendientesAntesDeEmitir(venta: {
  ventaId: string
  clienteId: string
  /** La clave del intento de venta: el cobro usa la misma, con sufijo. */
  clave: string
  /** "Boleta de $3.290". */
  detalle: string
  /** ISO. */
  fecha: string
  /** Un cobro por medio: uno solo, o las partes del pago con dos medios. */
  cobros: ReadonlyArray<{ medioPago: string; monto: number }>
}): CobroPendiente[] {
  const base = { ventaId: venta.ventaId, clienteId: venta.clienteId, fecha: venta.fecha }
  if (venta.cobros.length === 1) {
    const [c] = venta.cobros
    return [{ ...base, monto: c.monto, medioPago: c.medioPago, detalle: venta.detalle, claveIdempotencia: `${venta.clave}:cobro` }]
  }
  return venta.cobros.map((c, i) => ({
    ...base,
    monto: c.monto,
    medioPago: c.medioPago,
    detalle: `${venta.detalle} (${clp(c.monto)})`,
    claveIdempotencia: `${venta.clave}:cobro:${i + 1}`,
    parte: i + 1,
  }))
}
