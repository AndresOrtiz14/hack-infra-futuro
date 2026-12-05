import type { CobroSinVenta } from '../api/cobro-integrado'
import { clp, fechaHora } from './format'

/**
 * LA BANDEJA DE COBROS SIN VENTA, EN PALABRAS (Pagos #3, 28-11-2026).
 *
 * La máquina de tarjetas cobró y la venta no quedó hecha: el dinero ya salió
 * de la cuenta del cliente y no hay boleta ni cobro en la caja. El servidor
 * los junta (`GET /pagos-pos/cobros/sin-venta`) y le manda un aviso al dueño
 * que lleva a la Caja, pero ninguna pantalla los mostraba: el aviso llegaba a
 * una pantalla donde no había nada que mirar.
 *
 * Acá se decide qué se dice; el componente solo lo dibuja.
 */

export interface ResumenDeLaBandeja {
  titulo: string
  total: number
}

export function resumenDeLaBandeja(cobros: readonly CobroSinVenta[]): ResumenDeLaBandeja | null {
  if (cobros.length === 0) return null
  const total = cobros.reduce((suma, c) => suma + c.monto, 0)
  const titulo =
    cobros.length === 1
      ? `La máquina cobró ${clp(total)} y la venta no quedó hecha`
      : `La máquina cobró ${cobros.length} veces sin que la venta quedara hecha (${clp(total)})`
  return { titulo, total }
}

export const QUE_HACER_CON_LA_BANDEJA =
  'El dinero ya salió de la cuenta del cliente. Por cada cobro, emite la venta o devuélvele el pago en la máquina.'

/** Si el cliente pagó un cobro que la caja ya había cancelado, y la venta se cobró con otro. */
export function esPagoDeMas(cobro: CobroSinVenta): boolean {
  return cobro.estado === 'cancelado'
}

export interface DetalleDelCobroSinVenta {
  /** "$12.990 · Caja 1 · Visa terminada en 4242 · autorización 123456" */
  linea: string
  /** Por qué no quedó la venta. */
  motivo: string
  /** "Desde el 28-11-2026 10:15" */
  desde: string | null
  /** La venta, si se sabe cuál es. */
  venta: string | null
}

export function detalleDelCobroSinVenta(cobro: CobroSinVenta): DetalleDelCobroSinVenta {
  const partes = [clp(cobro.monto), cobro.terminal.nombre || 'Máquina']
  const tarjeta = cobro.tarjeta
  if (tarjeta?.tipo === 'efectivo') partes.push('en efectivo en la máquina')
  else if (tarjeta?.marca && tarjeta.ultimos4) partes.push(`${tarjeta.marca} terminada en ${tarjeta.ultimos4}`)
  else if (tarjeta?.marca) partes.push(tarjeta.marca)
  if (cobro.autorizacion) partes.push(`autorización ${cobro.autorizacion}`)
  return {
    linea: partes.join(' · '),
    motivo:
      cobro.motivoSinVenta ??
      (esPagoDeMas(cobro)
        ? 'El cliente pagó un cobro que se había cancelado, y la venta ya tenía otro cobro: devuélvele este pago.'
        : 'La máquina cobró, pero la venta no quedó emitida.'),
    desde: cobro.sinVentaDesde ? `Desde el ${fechaHora(cobro.sinVentaDesde)}` : null,
    venta: textoDeLaVenta(cobro),
  }
}

function textoDeLaVenta(cobro: CobroSinVenta): string | null {
  const venta = cobro.venta
  if (venta === null) return null
  const documento = venta.tipoDocumento === 'factura' ? 'Factura' : venta.tipoDocumento === 'boleta' ? 'Boleta' : 'Venta'
  const folio = venta.folio !== null ? ` N° ${venta.folio}` : ''
  const estado = venta.estado === 'borrador' ? 'sin emitir' : venta.estado === 'anulada' ? 'anulada' : venta.estado
  return estado ? `${documento}${folio}: ${estado}` : `${documento}${folio}`
}
