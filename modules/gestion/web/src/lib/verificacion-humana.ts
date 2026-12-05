/**
 * EL CAPTCHA AL CREAR UN NEGOCIO (Cloudflare Turnstile, #141 de la lista del 29-11).
 *
 * El alta es pública y hasta acá solo la frenaban tres por minuto por IP:
 * alguien podía llenar la base de negocios inventados y mandar miles de correos
 * de bienvenida desde nuestra casilla. Con la casilla de Cloudflare, la persona
 * prueba que no es un programa antes de crear.
 *
 * Todo depende de una sola variable, la clave del sitio
 * (`VITE_TURNSTILE_SITE_KEY`). Sin ella no se muestra nada y el registro queda
 * como siempre. La que decide es la clave secreta del backend: con ella puesta,
 * un alta sin la casilla se rechaza.
 */

/** El script de Turnstile, para dibujar la casilla cuando la pantalla la pida. */
export const SCRIPT_DE_TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

/** La clave del sitio, o `null` si no hay: entonces no se pide nada. */
export function claveDelSitio(
  env: { VITE_TURNSTILE_SITE_KEY?: string } = import.meta.env as { VITE_TURNSTILE_SITE_KEY?: string },
): string | null {
  const clave = (env.VITE_TURNSTILE_SITE_KEY ?? '').trim()
  return clave === '' ? null : clave
}

/** Falta marcar la casilla: hay captcha y todavía no hay respuesta de Cloudflare. */
export function faltaLaVerificacion(clave: string | null, respuesta: string | null): boolean {
  return clave !== null && (respuesta === null || respuesta === '')
}
