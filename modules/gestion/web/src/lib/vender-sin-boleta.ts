import { mostradorApi } from '../api/mostrador'
import { RespuestaConError } from '../api/errores'

/**
 * VENDER SIN BOLETA PIDE LA CLAVE DE UN ADMINISTRADOR, SI EL NEGOCIO EMITE CON
 * EL SII (28-11-2026, F7).
 *
 * "Interno" se elegía con un toque y el servidor lo aceptaba de cualquiera. En
 * un negocio que emite con HiGestio eso es vender sin boleta. Ahora el cajero
 * toca "Interno", el administrador escribe su clave, y la venta lleva esa
 * autorización (una venta, media hora). El servidor la exige; la pantalla la
 * pide antes para no dejar al cajero chocando al cobrar. El negocio que no
 * emite con el SII sigue como siempre.
 */

/** El código con que el servidor rechaza la venta interna sin autorización (o con una vencida). */
export const CODIGO_INTERNO_SIN_AUTORIZAR = 'INTERNO_SIN_AUTORIZAR'

/** ¿Elegir este documento pide la clave? Solo el interno, en el negocio que emite, sin autorización en la mano. */
export function pideClaveParaVenderSinBoleta(documento: string, emiteConSii: boolean, autorizacion: string | null): boolean {
  return documento === 'ticket' && emiteConSii && autorizacion === null
}

/**
 * Pide la autorización con la clave del administrador. `null` si el servidor
 * todavía no la conoce (uno anterior a esta regla, que contesta 404): ese
 * servidor tampoco la exige, así que se vende como antes.
 */
export async function autorizarVenderSinBoleta(clave: string): Promise<string | null> {
  try {
    return (await mostradorApi.autorizarInterno(clave)).autorizacionId
  } catch (e) {
    if (e instanceof RespuestaConError && e.status === 404) return null
    throw e
  }
}
