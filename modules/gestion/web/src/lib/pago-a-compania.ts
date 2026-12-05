import { RespuestaConError } from '../api/errores'

/**
 * "LE PAGUÉ A LA COMPAÑÍA" POR MÁS DE LO QUE SE LE DEBE (P9, 28-11-2026).
 *
 * Con solo el permiso de recargas se podía anotar un pago por el monto que
 * fuera, y un pago inventado bajaba lo que el cierre espera en el cajón. Ahora
 * el servidor deja pagar hasta lo que se le debe a esa compañía, y pagar más
 * (un adelanto, un cobro distinto de la compañía) pide la clave de un
 * administrador: contesta 409 `PAGO_A_COMPANIA_PIDE_CLAVE`, y la pantalla la
 * pide ahí mismo, sin perder lo escrito.
 */
export const PAGO_A_COMPANIA_PIDE_CLAVE = 'PAGO_A_COMPANIA_PIDE_CLAVE'

export function elPagoPideClave(error: unknown): error is RespuestaConError {
  return error instanceof RespuestaConError && error.codigo === PAGO_A_COMPANIA_PIDE_CLAVE
}

/** Los motivos de siempre para pagar más de lo que se debe, para tocar en vez de escribir. */
export const MOTIVOS_DEL_PAGO_DE_MAS = ['Le pagué por adelantado', 'La compañía me cobró más', 'Corrijo un pago anotado de menos']

/** Lo que dice el cuadro de la clave: lo que contestó el servidor (cuánto se debe), y que queda anotado. */
export function textoDelPagoDeMas(mensajeDelServidor: string): string {
  return `${mensajeDelServidor} Queda en la bitácora con el motivo.`
}
