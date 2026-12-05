import { numeroDocumento } from './estado-venta'

interface ConNumero {
  tipoDocumento: string
  correlativo: number | null
  /** El que la venta guarda cuando el SII acepta el documento. */
  folio?: number | null
  /** El que fiscal asignó al emitir: el mismo del papel, desde el primer segundo. */
  folioAsignado?: number | null
}

/**
 * EL NÚMERO DE UNA VENTA, COMO LO VE LA PERSONA.
 *
 * Una boleta o factura se nombra por su folio: es el número que tiene el papel,
 * y el que va a decir el cliente si vuelve con ella. Mostrar el número interno
 * al lado de un papel que dice otro obligaba a adivinar cuál es cuál.
 *
 * El folio sale primero de `folioAsignado`, que existe desde que se emite, y
 * si no de `folio`, que llega cuando el SII acepta. El comprobante interno
 * queda con su número interno.
 *
 * VA AL LADO DEL NOMBRE DEL DOCUMENTO: "Boleta N° 816", "Comprobante interno
 * N° 2". Por eso el interno va con `N°` a secas: con el prefijo suelto salía
 * "Comprobante interno Interno N° 2". Para el número solo, sin el nombre al
 * lado (una lista, la última venta), está `numeroSuelto`.
 *
 * LA BOLETA SIN FOLIO LO DICE. Mostraba "N° 17", el número interno con el
 * prefijo de los documentos tributarios, y en Mis ventas se veía igual que una
 * boleta de verdad aunque el SII no la conoce.
 */
export function numeroParaMostrar(venta: ConNumero): string {
  if (venta.tipoDocumento !== 'ticket') {
    const folio = venta.folioAsignado ?? venta.folio
    if (folio != null) return `N° ${folio}`
    if (venta.correlativo != null) return `sin folio · ref. ${venta.correlativo}`
  }
  return venta.correlativo == null ? '' : `N° ${venta.correlativo}`
}

/**
 * EL NÚMERO SOLO, SIN EL NOMBRE DEL DOCUMENTO AL LADO: "N° 816" o "Interno
 * N° 2". En una lista donde conviven los dos tipos, el "Interno" es lo único
 * que dice que ese 2 no es una boleta.
 */
export function numeroSuelto(venta: ConNumero): string {
  if (venta.tipoDocumento === 'ticket') return numeroDocumento(venta.tipoDocumento, venta.correlativo)
  return numeroParaMostrar(venta)
}

/**
 * ¿Lo que se tipeó en el buscador es el número de esta venta?
 *
 * Encuentra por el folio del papel y también por el número interno, con o sin
 * prefijo ("interno 4", "Interno N° 4"): el cliente trae el folio, pero el que
 * atiende puede haber anotado el interno antes de este cambio. El "NI° 4" de
 * antes del glosario también se sigue encontrando: está anotado en cuadernos.
 */
export function buscaPorNumero(venta: ConNumero, texto: string): boolean {
  const buscado = sinAdornos(texto)
  if (!buscado) return false
  const esInterno = venta.tipoDocumento === 'ticket' && venta.correlativo != null
  const candidatos = [
    // El número que se ve, sin "°" ni espacios: "n90063" encuentra "90063" y "N° 90063".
    sinAdornos(numeroSuelto(venta)),
    // El interno, que es el que se veía antes.
    String(venta.correlativo ?? ''),
    sinAdornos(numeroDocumento(venta.tipoDocumento, venta.correlativo)),
    esInterno ? `interno${venta.correlativo}` : '',
    esInterno ? `ni${venta.correlativo}` : '',
  ]
  return candidatos.some((c) => c !== '' && c.includes(buscado))
}

function sinAdornos(texto: string): string {
  return texto.trim().toLowerCase().replace(/[°\s]/g, '')
}
