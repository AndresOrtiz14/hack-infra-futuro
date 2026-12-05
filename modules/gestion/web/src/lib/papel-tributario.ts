import { cantidad, clp } from './format'
import { diferenciaDeRedondeo, redondearAEfectivo, vueltoEnEfectivo } from './efectivo'

/**
 * QUÉ LLEVA EL PAPEL DE UNA VENTA.
 *
 * Vive fuera del ticket para poder probarlo: acá se decide si lo que se lleva el
 * cliente es una boleta o no, y eso no puede depender de cómo quedó armado el JSX.
 *
 * Lo que el SII exige impreso en la boleta sale de su formato de boletas
 * electrónicas (versión 4.00, columna "I"): el tipo de documento en palabras, el
 * folio, la fecha, el RUT y la razón social del emisor, el detalle, el IVA, el
 * total y la leyenda "Verifique en www.sii.cl".
 *
 * EL TIMBRE EN EL PAPEL ES OPCIONAL desde el 1 de enero de 2026 (Res. Ex. SII
 * N° 207, de 2025). Sigue siendo obligatorio dentro del XML, que es lo que recibe
 * el SII. Por eso se imprime cuando ya existe, y cuando no, el papel sale igual.
 */

/**
 * El formato del SII pide el tipo de documento "traduciendo el código a
 * palabras". "BOLETA" a secas no es ninguno de sus nombres.
 */
const NOMBRE_DEL_SII: Record<number, string> = {
  33: 'FACTURA ELECTRÓNICA',
  34: 'FACTURA NO AFECTA O EXENTA ELECTRÓNICA',
  39: 'BOLETA ELECTRÓNICA',
  41: 'BOLETA NO AFECTA O EXENTA ELECTRÓNICA',
  // Las notas también se imprimen: la de crédito es el papel que se lleva el
  // cliente al que se le devolvió la plata.
  56: 'NOTA DE DÉBITO ELECTRÓNICA',
  61: 'NOTA DE CRÉDITO ELECTRÓNICA',
}

export interface DatosDelPapel {
  /** 'boleta', 'factura' o 'ticket', que es el comprobante interno. */
  tipoDocumento: string
  /** Código del SII del documento (39, 41, 33, 34), cuando la venta ya tiene uno. */
  tipoDte?: number | null
  /** Folio autorizado por el SII. */
  folio: number | null
  /** Número interno de la venta. */
  correlativo: number | null
  /** El timbre como imagen, si ya existe. */
  timbrePng?: string | null
  /**
   * Se vendió sin folios, con boleta pendiente (H7 del 03-12-2026): la boleta
   * sale cuando el negocio cargue folios, y el papel lo dice.
   */
  boletaPendiente?: boolean
}

export interface PiezasDelPapel {
  titulo: string
  /**
   * El documento tributario que este papel NO es, cuando le falta el folio
   * ("boleta", "factura"), para imprimir "No válido como boleta". `null` si el
   * papel es lo que dice ser.
   */
  noValidoComo: string | null
  /** "N° 1234" con el folio, "N° 42" en el comprobante interno, o nada. */
  numero: string | null
  /** Documento tributario que todavía no tiene folio. */
  folioPendiente: boolean
  /**
   * Lo que se dice del folio que falta: "Folio del SII pendiente", o si se
   * vendió sin folios, cuándo sale la boleta. `null` con folio.
   */
  queFaltaDelFolio: string | null
  conTimbre: boolean
  /** La leyenda "Verifique en www.sii.cl". */
  conLeyendaSii: boolean
}

/** El papel de la venta con boleta pendiente: el comprobante provisorio dice cuándo sale la de verdad. */
export const BOLETA_AL_CARGAR_FOLIOS = 'Tu boleta se emite cuando el negocio cargue folios'

export function piezasDelPapel(datos: DatosDelPapel): PiezasDelPapel {
  if (datos.tipoDocumento === 'ticket') {
    return {
      titulo: 'COMPROBANTE INTERNO',
      noValidoComo: null,
      numero: datos.correlativo != null ? `N° ${datos.correlativo}` : null,
      folioPendiente: false,
      queFaltaDelFolio: null,
      conTimbre: false,
      conLeyendaSii: false,
    }
  }

  // El número de un documento tributario es el FOLIO y nada más: imprimir
  // "BOLETA N° 42" con el correlativo haría pasar por boleta un número que el
  // SII no conoce.
  const conFolio = datos.folio != null
  const nombre = datos.tipoDte != null ? NOMBRE_DEL_SII[datos.tipoDte] : undefined
  // SIN FOLIO NO SE LLAMA BOLETA. El papel decía "BOLETA" arriba y "Documento
  // emitido electrónicamente" abajo, y el cliente se llevaba algo que parecía
  // una boleta y el SII no conoce. El nombre del documento va solo con folio.
  return {
    titulo: conFolio ? (nombre ?? datos.tipoDocumento.toUpperCase()) : 'COMPROBANTE DE VENTA',
    noValidoComo: conFolio ? null : datos.tipoDocumento === 'factura' ? 'factura' : 'boleta',
    numero: conFolio ? `N° ${datos.folio}` : null,
    folioPendiente: !conFolio,
    queFaltaDelFolio: conFolio ? null : datos.boletaPendiente ? BOLETA_AL_CARGAR_FOLIOS : 'Folio del SII pendiente',
    conTimbre: conFolio && Boolean(datos.timbrePng),
    // La leyenda va con el folio, haya timbre o no: es lo que le dice al
    // comprador dónde verificar su boleta.
    conLeyendaSii: conFolio,
  }
}

/**
 * EL FOLIO QUE LLEVA EL PAPEL: el que contestó fiscal, y si no contestó, el que
 * la venta ya trae.
 *
 * Importa desde que el papel sin folio dice "No válido como boleta". Fiscal se
 * consulta aparte (`dteApi.paraElPapel`) y esa consulta NUNCA falla hacia
 * afuera: si el wifi se corta, devuelve todo en null, que es indistinguible de
 * "esta venta no tiene folio". Una reimpresión con esa consulta caída imprimía
 * "No válido como boleta" sobre una boleta que sí lo tiene. La venta ya trae el
 * número en la mano: `folio` cuando el SII la aceptó, y `folioAsignado` desde el
 * segundo en que se emitió.
 */
export function folioDelPapel(
  contestadoPorFiscal: number | null | undefined,
  venta: { folio?: number | null; folioAsignado?: number | null },
): number | null {
  return contestadoPorFiscal ?? venta.folio ?? venta.folioAsignado ?? null
}

/**
 * EL RENGLÓN DE LA CANTIDAD: "  0,5 kg x $11.990".
 *
 * Con coma y con la unidad, como en el resto del sistema. Salía "0.5 x
 * $11.990": en Chile "0.5" se lee como cinco décimas o como quinientos, y sin
 * el "kg" no se sabe si es medio kilo o media unidad.
 */
export function renglonDeCantidad(l: { cantidad: number; unidad?: string | null; precioUnitario: number }): string {
  return `  ${cantidad(l.cantidad, l.unidad)} x ${clp(l.precioUnitario)}`
}

/**
 * CON QUÉ SE PAGÓ, PARA LA REIMPRESIÓN.
 *
 * El fiado no tiene cobro (no entró plata), así que el servidor no manda medio
 * de pago y el papel reimpreso dejaba de decir que era fiado: el cliente se
 * llevaba un comprobante de su deuda que no decía que era una deuda. Lo que sí
 * queda es la forma de pago fiscal, que en el fiado es 'credito'.
 */
export function medioDelPapel(venta: { medioPago?: string | null; formaPago?: string }): string | undefined {
  if (venta.medioPago) return venta.medioPago
  return venta.formaPago === 'credito' ? 'fiado' : undefined
}

/** Una línea de una venta ya hecha, como la devuelve el servidor. */
export interface LineaVendida {
  descripcion: string
  cantidad: number
  precioUnitario: number
  precioUnitarioBruto: number | null
  subtotal: number
  /** Rebaja de la línea en pesos, con IVA incluido. */
  descuento?: number
  /** 'un', 'kg', 'lt'... Un backend anterior no la manda. */
  unidadMedida?: string
}

export interface LineaDelPapel {
  descripcion: string
  cantidad: number
  /** 'kg', 'lt'... para que se lea "0,5 kg" y no "0.5". */
  unidad?: string
  precioUnitario: number
  descuento: number
  total: number
}

/**
 * LA LÍNEA DE UNA VENTA YA HECHA, PARA REIMPRIMIRLA.
 *
 * Lo que vale la línea es lo que se pagó por ella: el precio de góndola por la
 * cantidad, menos la rebaja, igual que `subtotalBruto()` en el servidor. La
 * reimpresión no restaba la rebaja, y el papel mostraba líneas que sumaban más
 * que el total. El formato del SII pide además imprimir el monto del descuento.
 */
export function lineaDelPapel(l: LineaVendida): LineaDelPapel {
  const descuento = l.descuento ?? 0
  return {
    descripcion: l.descripcion,
    cantidad: l.cantidad,
    unidad: l.unidadMedida,
    precioUnitario: l.precioUnitarioBruto ?? l.precioUnitario,
    descuento,
    // Una línea vieja sin precio bruto cae al subtotal, que es lo único que hay.
    total: l.precioUnitarioBruto != null ? Math.round(l.precioUnitarioBruto * l.cantidad) - descuento : l.subtotal,
  }
}

/** Un renglón de la parte del pago del papel: "Paga con  $5.000". */
export interface RenglonDelPago {
  izq: string
  der: string
  fuerte?: boolean
}

/**
 * LO QUE VA DEBAJO DEL TOTAL: el redondeo del efectivo, con cuánto pagó y el
 * vuelto, para que el papel cuadre a la vista.
 *
 * En efectivo se cobra redondeado a $10 (no circulan monedas de $1 ni de $5),
 * pero el documento dice el total exacto. Sin el renglón del redondeo el papel
 * decía "TOTAL $1.234 · Paga con $2.000 · Vuelto $770", y la cuenta no daba:
 * el cliente que la sacaba creía que le habían dado mal el vuelto.
 */
export function renglonesDelPago(datos: {
  medioPago?: string | null
  total: number
  paga?: number | null
}): RenglonDelPago[] {
  if (datos.medioPago !== 'efectivo') return []
  const renglones: RenglonDelPago[] = []
  const diferencia = diferenciaDeRedondeo(datos.total)
  if (diferencia !== 0) {
    renglones.push({ izq: 'Redondeo', der: diferencia > 0 ? `+${clp(diferencia)}` : `-${clp(-diferencia)}` })
    renglones.push({ izq: 'A pagar en efectivo', der: clp(redondearAEfectivo(datos.total)), fuerte: true })
  }
  if (datos.paga != null && datos.paga > 0) {
    renglones.push({ izq: 'Paga con', der: clp(datos.paga) })
    renglones.push({ izq: 'Vuelto', der: clp(vueltoEnEfectivo(datos.paga, datos.total) ?? 0) })
  }
  return renglones
}

/**
 * DÓNDE SE CONSULTA SIN ESCANEAR: "higestio.com/boleta", sacado del enlace del
 * QR. Ahí el comprador busca su boleta con el RUT, el número, el día y el
 * total, que son los datos que trae el papel. `null` sin enlace.
 */
export function direccionDeConsulta(urlConsulta: string | null | undefined): string | null {
  if (!urlConsulta) return null
  try {
    return `${new URL(urlConsulta).host}/boleta`
  } catch {
    return null
  }
}
