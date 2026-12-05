import { clp, fechaHora } from '../../lib/format'
import { renglonDeCantidad } from '../../lib/papel-tributario'
import type { DocumentoDeLaCaja, MedioDeLaCaja } from './cobro'

/**
 * EL COMPROBANTE PROVISORIO DE UNA VENTA SIN INTERNET (30-10-2026).
 *
 * Sin internet no hay boleta: el folio lo da el servidor y el documento se
 * firma allá. El cliente que pagó igual se lleva un papel, y ese papel dice
 * la verdad (la misma idea del restaurant, `web/src/lib/papel-provisorio.ts`):
 *
 * - **No se llama boleta.** "COMPROBANTE PROVISORIO" y "No válido como
 *   boleta": un papel que dice "boleta" sin folio es peor que uno que dice lo
 *   que es.
 * - **Sin folio, sin "Verifique en www.sii.cl" y sin timbre**: es lo que el SII
 *   exige en la boleta impresa, y ponerlo aquí haría pasar este papel por una.
 *   Tampoco neto ni IVA: no es un documento tributario.
 * - **Dice cuándo sale la de verdad**: al volver la conexión la venta sube y
 *   el servidor emite la boleta con su folio.
 * - **El negocio, la hora, lo vendido, el total, el pago y el vuelto**: con
 *   eso se encuentra la venta en el Historial si el cliente vuelve con el
 *   papel.
 *
 * Esto arma los renglones; los imprime `components/ComprobanteProvisorio.tsx`
 * con el mismo papel de 80 mm del ticket.
 */

export type RenglonDelPapel =
  | { tipo: 'titulo'; texto: string }
  | { tipo: 'texto'; texto: string; fuerte?: boolean }
  | { tipo: 'par'; izquierda: string; derecha: string; fuerte?: boolean }
  | { tipo: 'separador' }

export interface VentaDelPapel {
  negocio: {
    nombre: string
    razonSocial?: string | null
    rut?: string | null
    giro?: string | null
    direccion?: string | null
    telefono?: string | null
  }
  /** Si el negocio emite boletas al SII: cambia lo que se promete al final. */
  emiteConSii: boolean
  tipoDocumento: DocumentoDeLaCaja
  /** La hora en que se apretó Cobrar. */
  cuando: string
  lineas: ReadonlyArray<{ descripcion: string; cantidad: number; unidad: string; precioUnitario: number; total: number }>
  total: number
  medio: MedioDeLaCaja
  /** Lo que se cobró de verdad: en efectivo, redondeado a $10. */
  aCobrar: number
  /** Con cuánto pagó en efectivo; `null` si fue justo o no es efectivo. */
  paga: number | null
  cliente: string | null
}

const NOMBRE_DEL_MEDIO: Record<MedioDeLaCaja, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  fiado: 'Fiado',
}

export function papelProvisorio(v: VentaDelPapel): RenglonDelPapel[] {
  const r: RenglonDelPapel[] = [{ tipo: 'titulo', texto: v.negocio.nombre }]
  const n = v.negocio
  if (n.razonSocial && n.razonSocial !== n.nombre) r.push({ tipo: 'texto', texto: n.razonSocial })
  if (n.rut) r.push({ tipo: 'texto', texto: `RUT ${n.rut}` })
  if (n.giro) r.push({ tipo: 'texto', texto: n.giro })
  if (n.direccion) r.push({ tipo: 'texto', texto: n.direccion })
  if (n.telefono) r.push({ tipo: 'texto', texto: `Tel ${n.telefono}` })
  r.push(
    { tipo: 'separador' },
    { tipo: 'texto', texto: 'COMPROBANTE PROVISORIO', fuerte: true },
    { tipo: 'texto', texto: 'No válido como boleta' },
    { tipo: 'texto', texto: fechaHora(v.cuando) },
    { tipo: 'separador' },
  )
  for (const l of v.lineas) {
    // La cantidad como en la boleta ("2 x $1.290", "0,755 kg x $2.990"): el mismo renglón del ticket.
    r.push({ tipo: 'texto', texto: l.descripcion }, { tipo: 'par', izquierda: renglonDeCantidad(l).trim(), derecha: clp(l.total) })
  }
  r.push({ tipo: 'separador' }, { tipo: 'par', izquierda: 'TOTAL', derecha: clp(v.total), fuerte: true })
  r.push({ tipo: 'par', izquierda: NOMBRE_DEL_MEDIO[v.medio], derecha: clp(v.aCobrar) })
  if (v.medio === 'efectivo') {
    const redondeo = v.aCobrar - v.total
    if (redondeo !== 0) r.push({ tipo: 'par', izquierda: 'Redondeo del efectivo', derecha: `${redondeo > 0 ? '+' : '-'}${clp(Math.abs(redondeo))}` })
    if (v.paga !== null && v.paga > v.aCobrar) {
      r.push({ tipo: 'par', izquierda: 'Paga con', derecha: clp(v.paga) }, { tipo: 'par', izquierda: 'Vuelto', derecha: clp(v.paga - v.aCobrar), fuerte: true })
    }
  }
  if (v.cliente) r.push({ tipo: 'par', izquierda: 'Cliente', derecha: v.cliente })
  const queSeEmite = v.emiteConSii && v.tipoDocumento !== 'ticket' ? 'La boleta' : 'El comprobante'
  r.push(
    { tipo: 'separador' },
    { tipo: 'texto', texto: 'Venta hecha sin internet.' },
    { tipo: 'texto', texto: `${queSeEmite} se emite al volver la conexión.` },
    { tipo: 'texto', texto: 'Gracias por tu compra' },
  )
  return r
}
