/**
 * IMPRIMIR SOLO AL COBRAR, en este equipo.
 *
 * En el mostrador con fila, apretar "Imprimir ticket" después de cada venta es
 * un toque más por cliente, y el que se olvida le entrega la venta sin boleta.
 * Encendido, el papel sale apenas se cobra: el comprobante interno al tiro, y
 * la boleta o la factura cuando llega su folio (sin folio no es boleta).
 *
 * Es del EQUIPO y no de la persona: es esta caja con esta térmica al lado. Va apagado por defecto: en un equipo
 * sin la térmica como predeterminada, abriría el diálogo de impresión en cada
 * venta.
 */
const CLAVE = 'gestio.vender.imprimir-al-cobrar'

export function imprimirAlCobrarGuardado(): boolean {
  try {
    return localStorage.getItem(CLAVE) === '1'
  } catch {
    return false
  }
}

export function guardarImprimirAlCobrar(activo: boolean): void {
  try {
    if (activo) localStorage.setItem(CLAVE, '1')
    else localStorage.removeItem(CLAVE)
  } catch {
    /* sin almacenamiento, vale para esta sesión */
  }
}

/**
 * ¿Sale el papel en este momento? El comprobante interno sale al cobrar; la
 * boleta y la factura esperan al folio, que es lo que las hace documento.
 */
export function salePapelAhora(
  activo: boolean,
  tipo: 'boleta' | 'factura' | 'ticket',
  momento: 'cobrada' | 'con_folio',
): boolean {
  if (!activo) return false
  return tipo === 'ticket' ? momento === 'cobrada' : momento === 'con_folio'
}

/**
 * CUÁNTO SE ESPERA EL FOLIO PARA EL PAPEL.
 *
 * Al cobrar, unos cuatro segundos: el folio sale en la misma llamada que emite
 * la venta, pero con el wifi del local la consulta puede tardar más que un
 * instante, y con menos de un segundo de espera la boleta salía sin folio (o no
 * salía) cuando el sistema andaba lento. Si no llegó, el cajero puede pedir que
 * salga apenas llegue: ahí se espera hasta medio minuto más.
 */
export const ESPERA_DEL_FOLIO_AL_COBRAR = { intentos: 8, esperaMs: 500 } as const
export const ESPERA_DEL_FOLIO_A_PEDIDO = { intentos: 30, esperaMs: 1000 } as const

/**
 * Con el folio ya preguntado, qué pasa con el papel de una boleta o factura:
 * sale (si imprime al cobrar), se ofrece imprimirlo cuando llegue (si el folio
 * no llegó), o nada (lo imprime el cajero con el botón). Un papel sin folio
 * no sale solo: no es una boleta.
 */
export function papelConElFolio(activo: boolean, folio: number | null): 'imprimir' | 'esperar_folio' | 'nada' {
  if (folio == null) return 'esperar_folio'
  return activo ? 'imprimir' : 'nada'
}
