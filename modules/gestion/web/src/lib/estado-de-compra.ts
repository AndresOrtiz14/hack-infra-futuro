import { ilaDeLaCompra, type CodigoIla, type IlaDeUnCodigo } from './impuesto-a-las-bebidas'
import { clp } from './format'

/** Cómo se muestra una factura de compra según su estado, y qué se puede hacer con ella. */
export interface LecturaDeCompra {
  tono: 'amber' | 'green' | 'red' | 'gray'
  sePuedePagar: boolean
  sePuedeAnular: boolean
}

/**
 * LO QUE SE PUEDE HACER CON UNA COMPRA.
 *
 * Pagada y anulada son finales. La lista ofrecía "Pagar" y "Anular" en todas
 * las filas, así que al mirar "Todas las de un proveedor" la factura ya pagada
 * invitaba a pagarla de nuevo, y el servidor contestaba con un error.
 */
export function lecturaDeCompra(estado: string, abonado = 0): LecturaDeCompra {
  // Con abonos ya salió plata por ella: el servidor no la deja anular.
  if (estado === 'pendiente') return { tono: 'amber', sePuedePagar: true, sePuedeAnular: abonado <= 0 }
  if (estado === 'pagada') return { tono: 'green', sePuedePagar: false, sePuedeAnular: false }
  if (estado === 'anulada') return { tono: 'red', sePuedePagar: false, sePuedeAnular: false }
  // La nota de crédito del proveedor: ya rebajó lo que tenía que rebajar.
  if (estado === 'aplicada') return { tono: 'green', sePuedePagar: false, sePuedeAnular: false }
  return { tono: 'gray', sePuedePagar: false, sePuedeAnular: false }
}

/**
 * LO QUE FALTA PAGAR: el saldo de cada pendiente (lo abonado ya salió). El
 * servidor de antes no manda saldo: ahí es el total.
 */
export function porPagar(facturas: readonly { estado: string; total: number; saldo?: number }[]): number {
  return facturas.filter((f) => f.estado === 'pendiente').reduce((suma, f) => suma + (f.saldo ?? f.total), 0)
}

/**
 * CÓMO SE LEE EL VENCIMIENTO EN LA FILA: "vence en 3 días", "vencida hace 2
 * días". `hoy` es AAAA-MM-DD del día local.
 */
export function lecturaDelVencimiento(
  fechaVencimiento: string | null | undefined,
  hoy: string,
): { texto: string; tono: 'error' | 'alerta' | 'gris' } | null {
  if (!fechaVencimiento) return null
  const dias = Math.round((Date.parse(`${fechaVencimiento}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000)
  if (dias < 0) return { texto: `vencida hace ${-dias} ${dias === -1 ? 'día' : 'días'}`, tono: 'error' }
  if (dias === 0) return { texto: 'vence hoy', tono: 'error' }
  if (dias <= 7) return { texto: `vence en ${dias} ${dias === 1 ? 'día' : 'días'}`, tono: 'alerta' }
  const [a, m, d] = fechaVencimiento.split('-')
  return { texto: `vence el ${d}-${m}-${a}`, tono: 'gris' }
}

/** Lo que suman las facturas de la lista. La anulada no es plata que se deba ni que se pagó. */
export function sumaDeCompras(
  facturas: readonly { estado: string; total: number; tipoDocumento?: string }[],
): number {
  // La nota de crédito resta: es plata que el proveedor te devolvió o descontó.
  return facturas
    .filter((f) => f.estado !== 'anulada')
    .reduce((suma, f) => suma + (f.tipoDocumento === 'nota_credito' ? -f.total : f.total), 0)
}

/**
 * LO QUE SE LE DICE ANTES DE ANULAR UNA COMPRA.
 *
 * Desde el 19-10 anular deshace lo que la compra hizo: la mercadería que entró
 * sale del stock, y el costo vuelve al de antes si esa compra fue el último
 * cambio. Si después entraron otras compras el promedio ya las mezcló y el
 * servidor no adivina, y si esa compra puso el primer costo no hay un antes:
 * en los dos casos el costo se queda y hay que revisarlo a mano.
 */
/** Por qué anular pide la clave, dicho junto al campo donde se escribe. */
export const PARA_ANULAR_UNA_COMPRA = 'Para anularla, pídele a un administrador que escriba su clave.'

export function avisoAntesDeAnular(etiquetaDelPapel: string): string {
  // Re-auditoría del 19-10: prometía "vuelve al de antes" también cuando esta
  // compra puso el primer costo del producto. Ahí no hay un antes al que
  // volver y el servidor lo deja como está (`era-el-primer-costo`): el texto
  // dice lo que de verdad pasa en los dos casos en que no vuelve.
  return (
    `Anular la compra ${etiquetaDelPapel}. La deuda deja de contar y la mercadería que entró con ella sale del stock. ` +
    'El costo de esos productos vuelve al de antes si esta compra fue su último cambio. ' +
    'Si esta compra les puso el primer costo, o si después entraron otras, el costo se queda como está: revísalo en Productos.'
  )
}

/**
 * CON QUÉ CANTIDAD NACE UN RENGLÓN DE LA COMPRA: ninguna.
 *
 * Traía un "1" que no se seleccionaba al tocar el campo, así que al escribir 24
 * quedaba 124 y multiplicaba el stock y la deuda con el proveedor. Vacío, el
 * botón "Anotar compra" no se prende hasta que alguien escriba cuántos llegaron.
 */
export const CANTIDAD_DE_RENGLON_NUEVO = ''

/**
 * CÓMO SE PIDE EL PRECIO DE CADA RENGLÓN.
 *
 * La factura del proveedor trae el precio neto y el IVA se suma aparte. La
 * boleta o la compra sin papel no dan crédito fiscal: lo que se pagó es costo
 * entero. Pedir "Precio neto, sin IVA" en una boleta contradecía el aviso de
 * arriba y llevaba a descontarle el IVA a mano a un precio que ya era el final.
 */
/**
 * SI EL PAPEL LLEVA IVA APARTE: la factura y la nota de crédito del proveedor.
 * La nota es el mismo documento al revés (resta del IVA crédito), así que sus
 * precios van netos y su total se abre igual.
 */
export function llevaIvaAparte(tipoDocumento: string): boolean {
  return tipoDocumento === 'factura' || tipoDocumento === 'nota_credito'
}

export function comoSePideElPrecio(tipoDocumento: string): {
  etiqueta: string
  ayuda: string
  nota: string
  /** Si el total se abre en neto más IVA. Sin factura no hay IVA que mostrar. */
  desglosaIva: boolean
} {
  if (llevaIvaAparte(tipoDocumento)) {
    return {
      etiqueta: 'Precio neto c/u',
      ayuda: 'Sin IVA',
      nota: 'El precio va NETO, sin IVA, tal como viene en la factura del proveedor.',
      desglosaIva: true,
    }
  }
  return {
    etiqueta: 'Precio c/u',
    ayuda: 'Lo que pagaste',
    nota: 'El precio va tal cual lo pagaste: sin factura no hay IVA que sumar ni descontar.',
    desglosaIva: false,
  }
}

/**
 * Cómo se llama la compra en pantalla.
 *
 * La de la feria no tiene folio, y "undefined", "null" o una celda vacía no le
 * dicen nada al que está mirando: se nombra por lo que es.
 */
export function etiquetaDeDocumento(factura: {
  numeroDocumento: string | null
  tipoDocumento?: string | null
}): string {
  if (factura.numeroDocumento !== null && factura.numeroDocumento !== '') {
    // La exenta tiene su propia numeración: la 120 exenta no es la factura 120.
    // Y la nota de crédito también: la nota 120 no es la factura 120.
    if (factura.tipoDocumento === 'nota_credito') return `Nota de crédito ${factura.numeroDocumento}`
    return factura.tipoDocumento === 'factura_exenta'
      ? `${factura.numeroDocumento} exenta`
      : factura.numeroDocumento
  }
  return factura.tipoDocumento === 'boleta' ? 'Boleta sin número' : 'Sin documento'
}

/**
 * LOS TOTALES DE LA COMPRA ANOTADA A MANO, como los va a guardar el servidor.
 *
 * El precio de la factura del proveedor viene NETO: el IVA se suma, por
 * renglón y redondeado al peso. El impuesto a las bebidas va APARTE, como en
 * el papel: por código, sobre la suma de sus renglones, y el IVA nunca se
 * calcula sobre él. Sin factura no hay ni IVA ni impuesto aparte: lo que se
 * pagó en la feria o con boleta es costo entero y ya los trae adentro.
 */
export function totalesDeLaCompraAMano(
  renglones: ReadonlyArray<{
    cantidad: string
    precioUnitario: string
    tasaIva: '19' | '0'
    codigoIla: CodigoIla | null
  }>,
  tipoDocumento: string,
  correccionesIla: Partial<Record<CodigoIla, number>> = {},
): { neto: number; iva: number; ila: IlaDeUnCodigo[]; total: number } {
  const conFactura = llevaIvaAparte(tipoDocumento)
  let neto = 0
  let iva = 0
  const netos: Array<{ codigoIla: CodigoIla | null; neto: number }> = []
  for (const r of renglones) {
    const cantidad = Number(r.cantidad.replace(',', '.'))
    const precio = Number(r.precioUnitario.replace(',', '.'))
    if (!Number.isFinite(cantidad) || !Number.isFinite(precio)) continue
    const linea = Math.round(cantidad * precio)
    neto += linea
    if (r.tasaIva === '19' && conFactura) iva += Math.round(linea * 0.19)
    netos.push({ codigoIla: conFactura ? r.codigoIla : null, neto: linea })
  }
  const ila = ilaDeLaCompra(netos, correccionesIla)
  return { neto, iva, ila, total: neto + iva + ila.reduce((suma, i) => suma + i.monto, 0) }
}

/**
 * "con $18.901 de impuesto a las bebidas": por qué neto más IVA no da el total.
 *
 * Cuando todo lo que la factura cobra aparte es impuesto a las bebidas, se dice
 * con su nombre: "otros impuestos" no le dice nada al dueño de la botillería.
 * Si hay algo más (una retención, otro impuesto), queda el nombre general.
 */
export function conOtrosImpuestos(factura: {
  otrosImpuestos?: number
  ilaPorCodigo?: ReadonlyArray<{ monto: number }>
}): string {
  const otros = factura.otrosImpuestos ?? 0
  const ila = (factura.ilaPorCodigo ?? []).reduce((suma, i) => suma + i.monto, 0)
  const monto = clp(otros)
  return ila > 0 && ila === otros ? `con ${monto} de impuesto a las bebidas` : `con ${monto} de otros impuestos`
}
