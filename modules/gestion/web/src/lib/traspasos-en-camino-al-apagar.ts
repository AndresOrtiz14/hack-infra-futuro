import { detalleDelError } from '../api/error-con-detalle'

/** El `code` con que el servidor rechaza apagar Traspasos con mercadería en camino. */
export const TRASPASOS_EN_CAMINO_AL_APAGAR = 'TRASPASOS_EN_CAMINO_AL_APAGAR'

/**
 * TRASPASOS NO SE APAGA CON MERCADERÍA EN CAMINO (01-12-2026).
 *
 * Con el módulo apagado, las pantallas esconden todo lo de traspasos y lo que
 * iba en camino no lo recibía nadie. El servidor ahora lo rechaza con un 409
 * que dice cuántos son y qué hacer. Ese mensaje se deja al lado de la casilla
 * de Traspasos, y no solo en el aviso que se va solo a los segundos: es justo
 * donde la persona lo apagó y adonde va a volver después de recibirlos.
 *
 * Devuelve el mensaje si el error es ese, o `null` si es otro.
 */
export function mensajeDeTraspasosEnCamino(e: unknown): string | null {
  if (detalleDelError(e).codigo !== TRASPASOS_EN_CAMINO_AL_APAGAR) return null
  return e instanceof Error && e.message !== '' ? e.message : null
}
