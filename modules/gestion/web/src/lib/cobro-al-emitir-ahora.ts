import type { MedioPago, RegistrarCobroInput } from '../api/caja'

/** Lo que hace falta de la venta en borrador para cobrarla. */
export interface BorradorACobrar {
  id: string
  clienteId: string
  /** Dato fiscal: 'contado', 'credito' (fiado) o 'sin_costo'. */
  formaPago?: string
  totales: { total: number }
}

/** Los medios que se ofrecen al emitir desde Mis ventas: los de siempre, sin fiado ni máquina. */
export const MEDIOS_AL_EMITIR_AHORA: ReadonlyArray<{ id: MedioPago; label: string }> = [
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'debito', label: 'Débito' },
  { id: 'credito', label: 'Crédito' },
  { id: 'transferencia', label: 'Transferencia' },
]

/**
 * ¿ESTE BORRADOR SE COBRA AL EMITIRLO?
 *
 * Sí, salvo el fiado (la deuda la anota tesorería al emitirse, y meter plata a
 * la caja sería declarar plata que no está) y lo que no cobra nada.
 */
export function seCobraAlEmitir(venta: BorradorACobrar): boolean {
  return venta.formaPago !== 'credito' && venta.formaPago !== 'sin_costo' && venta.totales.total > 0
}

/**
 * EL COBRO DE UN BORRADOR QUE SE EMITE DESDE MIS VENTAS.
 *
 * "Emitir ahora" emitía la boleta y nada más: la venta quedaba emitida, la
 * plata no entraba a la caja y no quedaba ningún aviso (revisión del front del
 * 15-09, roto-31). Ahora se cobra igual que en Vender: el total exacto de la
 * venta, con el medio que se eligió.
 *
 * La clave sale de la venta: un doble toque o un reintento sobre la misma
 * venta devuelven el mismo cobro en vez de cobrarla dos veces.
 */
export function cobroAlEmitirAhora(venta: BorradorACobrar, medioPago: MedioPago, fecha: string): RegistrarCobroInput | null {
  if (!seCobraAlEmitir(venta)) return null
  const monto = venta.totales.total
  return {
    claveIdempotencia: `emitir-ahora:${venta.id}:cobro`,
    clienteId: venta.clienteId,
    fecha,
    medioPago,
    imputaciones: [{ ventaId: venta.id, monto, saldoPendiente: monto }],
  }
}
