/**
 * UNA DIRECCIÓN A LA QUE SE PUEDE MANDAR A LA PERSONA.
 *
 * Hay pantallas que mandan el navegador a una dirección que contesta el
 * servidor: la pasarela de pago para inscribir la tarjeta, la autorización de
 * Mercado Pago. Si esa respuesta trajera un `javascript:` (por un error, o
 * porque alguien la metió en el camino), `window.location.assign` lo correría
 * dentro de HiGestio con la sesión abierta. Solo se sale a `http` o `https`.
 *
 * Devuelve la dirección lista para usar, o `null` si no es una página web.
 */
export function direccionWeb(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.trim() === '') return null
  try {
    const url = new URL(valor.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}
