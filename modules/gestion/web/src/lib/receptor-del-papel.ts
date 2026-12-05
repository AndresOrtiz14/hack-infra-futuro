import { formatearRut } from './rut'

/**
 * A QUIÉN VA LA FACTURA, PARA EL PAPEL.
 *
 * El papel de la factura no traía al cliente: sin su RUT, razón social, giro y
 * dirección no sirve como factura (es lo que el formato del SII pide para la
 * representación impresa). Manda lo que la venta congeló al emitir
 * (`venta.receptor`); con un servidor anterior, que no lo manda, la ficha del
 * cliente. En la boleta y el comprobante interno no va nada.
 */
export interface ReceptorDelPapel {
  rut: string
  razonSocial: string | null
  giro: string | null
  direccion: string | null
  comuna: string | null
}

export function receptorDelPapel(
  tipoDocumento: string,
  desdeLaVenta: ReceptorDelPapel | null | undefined,
  cliente?: {
    rut: string | null
    razonSocial?: string | null
    nombre?: string
    giro?: string | null
    direccionFiscal?: string | null
    comuna?: string | null
  } | null,
): ReceptorDelPapel | null {
  if (tipoDocumento !== 'factura') return null
  if (desdeLaVenta) return desdeLaVenta
  if (!cliente?.rut) return null
  return {
    rut: cliente.rut,
    razonSocial: cliente.razonSocial || cliente.nombre || null,
    giro: cliente.giro ?? null,
    direccion: cliente.direccionFiscal ?? null,
    comuna: cliente.comuna ?? null,
  }
}

/** Los renglones del cliente en el papel de la factura, en el orden del formato del SII. */
export function renglonesDelReceptor(receptor: ReceptorDelPapel | null | undefined): string[] {
  if (!receptor) return []
  const direccion = [receptor.direccion, receptor.comuna].filter((x) => x && x.trim()).join(', ')
  return [
    receptor.razonSocial ? `Señor(es): ${receptor.razonSocial}` : null,
    `RUT: ${formatearRut(receptor.rut)}`,
    receptor.giro ? `Giro: ${receptor.giro}` : null,
    direccion ? `Dirección: ${direccion}` : null,
  ].filter((r): r is string => r !== null)
}
