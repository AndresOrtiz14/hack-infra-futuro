import { detalleDelError } from '../api/error-con-detalle'

/**
 * LO QUE SE ESCRIBIÓ EN "LLEGÓ MERCADERÍA", "MERMA" O "RECONTAR", ANTES DE
 * MANDARLO.
 *
 * Auditoría del 19-10: escribir 0 en una llegada o en una merma pasaba la
 * pantalla y el servidor contestaba algo técnico; y recontar el mismo número
 * que ya había salía como error rojo ("no hay nada que corregir"), cuando
 * contar y que calce es la mejor noticia del día.
 */
export type Accion = 'entrada' | 'ajuste' | 'merma'

/** El aviso en palabras para lo escrito, o `null` si se puede mandar. */
export function avisoDeLaCantidad(tipo: Accion, cantidad: number): string | null {
  if (!Number.isFinite(cantidad) || cantidad < 0) return 'Escribe la cantidad con números, por ejemplo 3 o 0,5.'
  if (tipo === 'entrada' && cantidad === 0) {
    return 'Escribe cuántas llegaron: tiene que ser más que cero. Si no llegó nada, no hace falta anotarlo.'
  }
  if (tipo === 'merma' && cantidad === 0) {
    return 'Escribe cuánto se perdió: tiene que ser más que cero. Si no se perdió nada, no hace falta anotarlo.'
  }
  return null
}

/** Recontar y encontrar lo mismo que dice el sistema: no se manda nada. */
export function recuentoCoincide(tipo: Accion, cantidad: number, stockActual: number): boolean {
  return tipo === 'ajuste' && Math.abs(cantidad - stockActual) < 1e-9
}

/**
 * El servidor dijo que el recuento coincidía. El de ahora lo contesta como
 * `resultado: 'sin-cambio'`; el de antes lo mandaba como error con el código
 * `AJUSTE_SIN_CAMBIO`. Las dos cosas son lo mismo y no son un error.
 */
export function esRecuentoSinCambio(respuestaOError: unknown): boolean {
  if (
    typeof respuestaOError === 'object' &&
    respuestaOError !== null &&
    (respuestaOError as { resultado?: unknown }).resultado === 'sin-cambio'
  ) {
    return true
  }
  return detalleDelError(respuestaOError).codigo === 'AJUSTE_SIN_CAMBIO'
}
