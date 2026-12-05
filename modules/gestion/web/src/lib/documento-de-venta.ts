/** Lo que sale del mostrador: los dos documentos del SII, o el comprobante interno. */
export type DocumentoDeVenta = 'boleta' | 'factura' | 'ticket'

/**
 * CON QUÉ DOCUMENTO ARRANCA CADA VENTA.
 *
 * El negocio que emite al SII vende con boleta: es lo que la ley pide en cada
 * venta. El comprobante interno es una de las tres opciones a la vista, y se
 * elige venta por venta. Sin SII, interno es lo único que hay.
 *
 * NUNCA PASA SOLO A INTERNO (decidido por Danilo el 24-10-2026). Antes, sin
 * folios de boleta la venta arrancaba como interno sin que nadie lo eligiera;
 * ahora sigue en boleta, el mostrador avisa que no quedan folios y el cajero
 * elige: cargar folios o vender con comprobante interno.
 */
export function documentoPorDefecto(emiteConSii: boolean): DocumentoDeVenta {
  return emiteConSii ? 'boleta' : 'ticket'
}

/**
 * CUANDO CAMBIA SI EL NEGOCIO EMITE (la configuración llega tarde, o se
 * enciende o apaga el SII con la pantalla abierta).
 *
 * Sin SII, interno es lo único que hay. Cuando el SII aparece después (la
 * configuración llegó tarde), la venta vuelve a boleta, salvo que la persona
 * haya elegido interno a mano. Que se acaben los folios NO cambia nada: eso lo
 * decide el cajero con el aviso a la vista (ver `documentoPorDefecto`).
 */
export function documentoAlCambiarLaEmision(
  actual: DocumentoDeVenta,
  emiteConSii: boolean,
  internoElegidoAMano: boolean,
): DocumentoDeVenta {
  if (!emiteConSii) return 'ticket'
  if (actual === 'ticket' && !internoElegidoAMano) return 'boleta'
  return actual
}

/**
 * El código del SII de los folios que gasta cada documento, con IVA y exento.
 *
 * LA VENTA SIN NADA CON IVA NO GASTA FOLIOS DE BOLETA: sale como boleta exenta
 * (41), que tiene sus propios folios. Lo mismo la factura (33 o 34). Mirar
 * solo los de 39 dejaba vender pan exento "con boleta" sin un solo folio de
 * 41: la venta se veía emitida y el documento nunca salía.
 */
const CODIGO_DE_FOLIOS: Record<DocumentoDeVenta, { afecta: string; exenta: string } | null> = {
  boleta: { afecta: '39', exenta: '41' },
  factura: { afecta: '33', exenta: '34' },
  ticket: null,
}

/**
 * ¿LA VENTA VA SIN IVA? Igual que el servidor: exenta cuando ninguna línea
 * lleva IVA. La cuenta vacía no es exenta, todavía no es nada.
 */
export function ventaSinIva(lineas: ReadonlyArray<{ tasaIva: string }>): boolean {
  return lineas.length > 0 && lineas.every((linea) => linea.tasaIva === '0')
}

/**
 * ¿SE ACABARON LOS FOLIOS DE ESTE DOCUMENTO?
 *
 * `folios` es lo que contesta el servidor (`{ '39': 120, '33': 0 }`), o `null`
 * si no se sabe (todavía no llegó, o un servidor anterior no deja que Vender lo
 * lea). Sin saber no se frena nada: se vende como siempre. El comprobante
 * interno no gasta folios. `exenta` dice si la venta sale sin IVA, y entonces
 * se miran los folios de la boleta o factura exenta.
 */
export function sinFoliosPara(
  documento: DocumentoDeVenta,
  folios: Record<string, number> | null | undefined,
  exenta = false,
): boolean {
  const codigos = CODIGO_DE_FOLIOS[documento]
  if (codigos === null || folios == null) return false
  return (folios[exenta ? codigos.exenta : codigos.afecta] ?? 0) <= 0
}

/** Cómo se llama el papel que sale: "boleta", o "boleta exenta" si va sin IVA. */
function nombreDelPapel(documento: 'boleta' | 'factura', exenta: boolean): string {
  return exenta ? `${documento} exenta` : documento
}

/**
 * LO QUE SE DICE ANTES DE COBRAR CUANDO NO QUEDAN FOLIOS.
 *
 * Antes se decía después: salía "Boleta emitida" en verde y un aviso rojo, y al
 * cajero se lo mandaba a Configuración, que no puede abrir. Ahora se dice antes,
 * y a quién le toca cargarlos depende de quién está en el mostrador.
 */
export function avisoSinFolios(documento: 'boleta' | 'factura', puedeCargarFolios: boolean, exenta = false): string {
  const nombre = nombreDelPapel(documento, exenta)
  const quien = puedeCargarFolios
    ? 'Cárgalos en Configuración, pestaña SII.'
    : 'Avísale al administrador para que los cargue.'
  return `No quedan folios de ${nombre}: sin folio el papel no sirve como ${nombre}. ${quien}`
}

/**
 * SIN FOLIOS DE BOLETA SE VENDE CON "BOLETA PENDIENTE" (H7 de la revisión del
 * 03-12-2026, opción B que eligió Danilo).
 *
 * Antes Vender bloqueaba el cobro y la única salida era el comprobante interno
 * con la clave del dueño en cada venta: sin él en el local, no se vendía. Ahora
 * la venta sale como boleta igual: el servidor la deja en "ventas sin boleta",
 * como ya hacían Encargos y la caja instalada, y su boleta se emite cuando el
 * negocio carga folios. El papel lo dice (ver `piezasDelPapel`).
 *
 * La factura sin folios sigue frenando: el cliente la pide para su
 * contabilidad, y un papel sin folio no le sirve.
 */
export function avisosDeFolios(input: {
  documento: DocumentoDeVenta
  emiteConSii: boolean
  folios: Record<string, number> | null | undefined
  exenta: boolean
  puedeCargarFolios: boolean
}): {
  /** No quedan folios del documento elegido. */
  sinFolios: boolean
  /** El aviso rojo que frena el cobro (la factura sin folios), o null. */
  frena: string | null
  /** El aviso amarillo de la boleta pendiente, que no frena, o null. */
  boletaPendiente: string | null
} {
  const { documento } = input
  if (!input.emiteConSii || documento === 'ticket' || !sinFoliosPara(documento, input.folios, input.exenta)) {
    return { sinFolios: false, frena: null, boletaPendiente: null }
  }
  const sinFolios = true
  if (documento === 'factura') {
    return { sinFolios, frena: avisoSinFolios(documento, input.puedeCargarFolios, input.exenta), boletaPendiente: null }
  }
  return { sinFolios, frena: null, boletaPendiente: avisoDeBoletaPendiente(input.puedeCargarFolios, input.exenta) }
}

/** "No quedan folios: las ventas salen con boleta pendiente. Carga folios en Configuración." */
export function avisoDeBoletaPendiente(puedeCargarFolios: boolean, exenta = false): string {
  const quien = puedeCargarFolios ? 'Carga folios en Configuración.' : 'Avísale al administrador para que cargue folios.'
  const cuales = exenta ? 'No quedan folios de boleta exenta' : 'No quedan folios'
  return `${cuales}: las ventas salen con boleta pendiente. ${quien}`
}

/**
 * LO QUE DICE EL BOTÓN DE COBRAR: el documento que sale, a la vista en el
 * momento de cobrar. "Cobrar $5.540" no decía si salía boleta o comprobante
 * interno, y lo único que lo decía era un botón chico arriba de la cuenta.
 *
 * Al negocio sin SII no se le dice "sin boleta": para él no hay otra cosa, y
 * repetírselo en cada venta sería un reto que no corresponde.
 */
export function textoDelCobro(input: {
  documento: DocumentoDeVenta
  emiteConSii: boolean
  fiado: boolean
  monto: string
}): string {
  const verbo = input.fiado ? 'Fiar' : 'Cobrar'
  if (!input.emiteConSii) return `${verbo} ${input.monto}`
  const como = input.documento === 'boleta' ? 'con boleta' : input.documento === 'factura' ? 'con factura' : 'sin boleta'
  return `${verbo} ${como} ${input.monto}`
}

/**
 * EL BOTÓN GRANDE DE COBRAR: QUÉ DICE Y SI SE PUEDE APRETAR.
 *
 * Con factura había dos problemas que la revisión del 18-10 vio con datos
 * reales. Sin folios de factura, el aviso rojo ofrecía pasar a comprobante
 * interno y abajo el botón grande seguía diciendo "Cobrar con factura $1.000":
 * dos salidas que se contradecían, y la grande no hacía nada más que un aviso
 * de error. Y la factura arrancaba a nombre del primer cliente de la lista, que
 * es un error tributario si nadie lo eligió. Ahora el botón grande dice lo que
 * pasa de verdad: si el documento no puede salir, lo dice y no se aprieta, y la
 * única salida es la del aviso.
 *
 * Solo decide la pantalla. Los mismos frenos siguen en `emitir()` para el
 * atajo de teclado, y no se toca nada de lo que va al servidor.
 */
export function cobroQueSeOfrece(input: {
  documento: DocumentoDeVenta
  emiteConSii: boolean
  fiado: boolean
  monto: string
  /** No quedan folios del documento elegido (el aviso rojo ya está a la vista). */
  sinFolios: boolean
  /** Es factura y todavía nadie eligió a nombre de quién va. */
  faltaElegirAQuienSeFactura: boolean
  /** La venta va sin IVA: el papel que falta es la boleta o factura exenta. */
  exenta?: boolean
}): { texto: string; habilitado: boolean } {
  // Sin folios de boleta se cobra igual, con boleta pendiente (H7 del 03-12-2026).
  if (input.emiteConSii && input.documento === 'boleta' && input.sinFolios) {
    return { texto: `${input.fiado ? 'Fiar' : 'Cobrar'} con boleta (sale al cargar folios) ${input.monto}`, habilitado: true }
  }
  if (input.emiteConSii && input.documento !== 'ticket' && input.sinFolios) {
    return { texto: `No quedan folios de ${nombreDelPapel(input.documento, input.exenta ?? false)}`, habilitado: false }
  }
  if (input.documento === 'factura' && input.faltaElegirAQuienSeFactura) {
    return { texto: 'Elige a quién le facturas', habilitado: false }
  }
  return { texto: textoDelCobro(input), habilitado: true }
}

/**
 * A NOMBRE DE QUIÉN VA LA VENTA. `''` si todavía falta elegirlo.
 *
 * La boleta y el comprobante interno van al Consumidor Final. El fiado y la
 * factura van a quien se eligió, y a nadie más: la factura antes tomaba sola al
 * primer cliente que se podía facturar, y una factura a nombre de otro es un
 * error tributario que después hay que anular con nota de crédito.
 */
export function aNombreDeQuien(input: {
  documento: DocumentoDeVenta
  fiado: boolean
  elegidoId: string
  consumidorFinalId: string | undefined
}): string {
  if (input.fiado || input.documento === 'factura') return input.elegidoId
  return input.consumidorFinalId ?? ''
}
