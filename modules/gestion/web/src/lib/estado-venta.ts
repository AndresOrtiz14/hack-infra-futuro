/**
 * Criterio único de "esta venta cuenta", para no repetirlo por pantalla.
 *
 * OJO con `congelada`: es el estado al que pasa una venta cuando el SII
 * ACEPTA su DTE (`dte-veredicto.handler.ts` la congela con el folio). O sea que
 * es MÁS definitiva que `emitida`, no menos. Las pantallas filtraban por
 * `estado === 'emitida'` a secas, así que el día que se conecte el SII de
 * verdad cada venta aceptada se caía de los totales del Resumen, de las
 * estadísticas de Mis ventas y del cierre de caja, y perdía el botón de anular.
 * En modo simulado no se nota porque nunca llega un veredicto.
 */

/**
 * Estados en los que la venta existe tributariamente y suma a los totales.
 *
 * Se exporta la lista y no solo el predicado porque hay consultas que necesitan
 * NOMBRAR esos estados (el resumen del filtro en Mis ventas le pasa al servidor
 * `?estado=emitida&estado=congelada`), y escribirlos a mano ahí sería tener el
 * criterio en dos lugares.
 */
export const ESTADOS_VIGENTES = ['emitida', 'congelada'] as const

const VIGENTES = new Set<string>(ESTADOS_VIGENTES)

export function esVentaVigente(estado: string): boolean {
  return VIGENTES.has(estado)
}

/**
 * ¿Se le puede hacer una nota de crédito? El backend acepta `emitida` o
 * `congelada` (ver `crear-nota-credito-borrador.use-case.ts`), así que el front
 * tiene que ofrecerlo en los dos.
 */
export function sePuedeAnular(estado: string): boolean {
  return esVentaVigente(estado)
}

/** "congelada" es jerga del dominio: al comerciante se le habla del SII. */
export function etiquetaEstado(estado: string): string {
  if (estado === 'congelada') return 'aceptada en el SII'
  return estado
}

export function tonoEstado(estado: string): 'green' | 'red' | 'gray' {
  if (esVentaVigente(estado)) return 'green'
  if (estado === 'anulada' || estado === 'rechazada') return 'red'
  return 'gray'
}

/**
 * Prefijo del número suelto según el tipo de documento: `N°` para los
 * tributarios (boleta y factura) e `Interno N°` para el comprobante interno.
 *
 * POR QUÉ HACE FALTA: cada tipo numera por su cuenta, así que en la misma lista
 * conviven una boleta N° 43 y un comprobante interno N° 2, y mañana también una
 * boleta N° 2. Sin el prefijo, dos filas con el mismo número son documentos
 * distintos y no hay forma de saberlo mirando. Antes decía "NI°", una sigla
 * que nadie sabía leer; el glosario (17-10) la cambió por "Interno N°".
 */
export function prefijoNumero(tipoDocumento: string): 'N°' | 'Interno N°' {
  return tipoDocumento === 'ticket' ? 'Interno N°' : 'N°'
}

/** "Interno N° 2" o "N° 43". Vacío si todavía es borrador y no tiene número. */
export function numeroDocumento(tipoDocumento: string, correlativo: number | null): string {
  if (correlativo == null) return ''
  return `${prefijoNumero(tipoDocumento)} ${correlativo}`
}

/**
 * Cómo se llama el documento para la persona: "Boleta", "Factura",
 * "Comprobante interno". Nunca "ticket": es la palabra interna del sistema y
 * el comerciante la lee como si fuera una boleta.
 */
export function nombreDelDocumento(tipoDocumento: string): string {
  if (tipoDocumento === 'factura') return 'Factura'
  if (tipoDocumento === 'ticket') return 'Comprobante interno'
  return 'Boleta'
}

/**
 * "Boleta emitida", "Comprobante interno emitido".
 *
 * El género va con el nombre: pegarle "emitida" a cualquier tipo daba
 * "Comprobante interno emitida", que se lee como un error del sistema. Es el
 * único lugar donde hace falta concordar, así que vive acá al lado del nombre.
 */
export function avisoDeEmision(tipoDocumento: string): string {
  const nombre = nombreDelDocumento(tipoDocumento)
  return tipoDocumento === 'ticket' ? `${nombre} emitido` : `${nombre} emitida`
}
