import { esVentaVigente } from './estado-venta'

/**
 * EL PAPEL DE UNA NOTA DE CRÉDITO.
 *
 * El cliente que devuelve algo se lleva plata del cajón y hasta ahora no se
 * llevaba nada escrito: la nota quedaba solo en el sistema. Acá se arma lo que
 * imprime el ticket a partir de la nota que devuelve el servidor, sin nada de
 * pantalla, para que las reglas se puedan probar.
 *
 * El número que se imprime es el FOLIO del SII, igual que en la boleta: el
 * correlativo interno no es un número que el SII conozca (lo resuelve
 * `piezasDelPapel`, que es quien sabe de eso).
 */

/** La nota como la devuelve `GET /notas-credito/:id`. */
export interface NotaParaElPapel {
  correlativo?: number | null
  folio?: number | null
  fecha: string
  motivo?: string
  codRef?: number
  formaDevolucion?: string
  lineas?: {
    descripcion: string
    cantidad: number
    unidadMedida?: string
    precioUnitario?: number
    precioUnitarioBruto?: number | null
    descuento?: number
    subtotal?: number
  }[]
  totales?: { total: number; netoGravado?: number; exento?: number; iva?: number }
}

export interface LineaDelPapelDeLaNota {
  descripcion: string
  cantidad: number
  unidad?: string
  precioUnitario: number
  descuento?: number
  total: number
}

export interface PapelDeLaNota {
  tipoDocumento: string
  tipoDte: number | null
  folio: number | null
  correlativo: number | null
  fecha: string
  referencia: string | null
  lineas: LineaDelPapelDeLaNota[]
  neto: number
  exento: number
  iva: number
  total: number
  timbrePng: string | null
}

/** Lo que el SII le dice a cada código de referencia, en palabras del mostrador. */
const QUE_HACE: Record<number, string> = {
  1: 'Anula',
  2: 'Corrige el texto de',
  3: 'Corrige los montos de',
}

/**
 * LA REFERENCIA AL DOCUMENTO DE ORIGEN: "Anula Boleta N° 42".
 *
 * Es lo primero que se mira en el papel de una devolución: sobre qué venta es.
 * Sin el nombre del documento de origen no se imprime nada, antes que imprimir
 * "Anula " colgado.
 */
export function referenciaDeLaNota(codRef: number | undefined, documentoDeOrigen: string): string | null {
  if (documentoDeOrigen.trim() === '') return null
  const que = QUE_HACE[codRef ?? 1] ?? 'Corrige'
  return `${que} ${documentoDeOrigen}`
}

/** Cómo se le devolvió la plata, para decirlo en la pantalla del detalle. */
export function comoSeDevolvio(forma: string | undefined): string | null {
  if (forma === 'efectivo') return 'Se devolvió en efectivo, del cajón'
  if (forma === 'tarjeta') return 'Se anuló en la máquina, vuelve a su tarjeta'
  if (forma === 'a_favor') return 'Quedó a favor en su cuenta'
  return null
}

export function papelDeLaNota(
  nota: NotaParaElPapel,
  extra: {
    documentoDeOrigen?: string
    tipoDte?: number | null
    folio?: number | null
    timbrePng?: string | null
    /** La de débito (24-10-2026) se imprime igual, con su nombre y su código 56. */
    tipo?: 'credito' | 'debito'
  } = {},
): PapelDeLaNota {
  const esDebito = extra.tipo === 'debito'
  const lineas = (nota.lineas ?? []).map((l) => {
    const unitario = l.precioUnitarioBruto ?? l.precioUnitario ?? 0
    return {
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      ...(l.unidadMedida ? { unidad: l.unidadMedida } : {}),
      precioUnitario: unitario,
      ...(l.descuento ? { descuento: l.descuento } : {}),
      total: l.subtotal ?? Math.round(unitario * l.cantidad - (l.descuento ?? 0)),
    }
  })
  return {
    tipoDocumento: esDebito ? 'nota de debito' : 'nota de credito',
    // 61 es la nota de crédito electrónica y 56 la de débito. Si fiscal ya contestó, manda lo suyo.
    tipoDte: extra.tipoDte ?? (esDebito ? 56 : 61),
    folio: extra.folio ?? nota.folio ?? null,
    correlativo: nota.correlativo ?? null,
    fecha: nota.fecha,
    referencia: referenciaDeLaNota(nota.codRef, extra.documentoDeOrigen ?? ''),
    lineas,
    neto: nota.totales?.netoGravado ?? 0,
    exento: nota.totales?.exento ?? 0,
    iva: nota.totales?.iva ?? 0,
    total: nota.totales?.total ?? 0,
    timbrePng: extra.timbrePng ?? null,
  }
}

/**
 * ¿ESTA NOTA TIENE PAPEL QUE IMPRIMIR?
 *
 * Solo la que de verdad salió. Una nota `anulada` es un borrador descartado y
 * una `rechazada` es la que el SII no aceptó: ninguna de las dos existe ante el
 * SII, así que ofrecer "Ver" sobre ellas llevaba a imprimir un papel titulado
 * "NOTA DE CRÉDITO ELECTRÓNICA" con el folio en blanco. El cliente se llevaría
 * de vuelta un comprobante de una devolución que el SII nunca vio.
 *
 * El criterio es el mismo de la venta vigente (`emitida` o `congelada`, que es
 * el estado al que pasa cuando el SII la acepta): no hay dos verdades sobre
 * cuándo un documento existe.
 */
export function sePuedeVerLaNota(estado: string): boolean {
  return esVentaVigente(estado)
}
