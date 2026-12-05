/**
 * El canal de ayuda, en un solo lugar. El correo desde el 15-09-2026 (PRD del
 * onboarding D3) y WhatsApp desde el 19-10-2026.
 */
export const CORREO_DE_SOPORTE = 'contacto@higestio.com'

/**
 * EL WHATSAPP DE AYUDA (19-10-2026), solo dígitos y con el 56 adelante.
 *
 * Sale solo de `VITE_WHATSAPP_SOPORTE`. Hasta el 03-11-2026 caía al celular de
 * Danilo cuando la variable no estaba; él pidió no publicar su número, así que
 * sin variable (o con `VITE_WHATSAPP_SOPORTE=no`) el botón no se muestra y la
 * ayuda queda por correo.
 */
export function whatsappDeSoporte(
  env: { VITE_WHATSAPP_SOPORTE?: string } = import.meta.env as { VITE_WHATSAPP_SOPORTE?: string },
): string | null {
  const crudo = (env.VITE_WHATSAPP_SOPORTE ?? '').trim()
  if (crudo === '' || crudo.toLowerCase() === 'no') return null
  const digitos = crudo.replace(/\D/g, '')
  return digitos.length >= 9 ? digitos : null
}

export interface ContextoDeAyuda {
  negocio?: string
  subdominio?: string
  pantalla?: string
  usuario?: string
  asunto?: string
}

/** Arma el `mailto:` con lo que nos sirve para ayudar sin preguntar de vuelta. */
export function enlaceDeSoporte(contexto: ContextoDeAyuda = {}): string {
  const quien = [contexto.negocio, contexto.subdominio ? `(${contexto.subdominio})` : undefined]
    .filter(Boolean)
    .join(' ')
  const asunto = contexto.asunto ?? (quien ? `Ayuda · ${quien}` : 'Ayuda con HiGestio')
  const lineas = [
    'Hola, necesito ayuda con:',
    '',
    '',
    '···',
    contexto.negocio ? `Negocio: ${contexto.negocio}` : undefined,
    contexto.subdominio ? `Dirección: ${contexto.subdominio}.higestio.com` : undefined,
    contexto.usuario ? `Usuario: ${contexto.usuario}` : undefined,
    contexto.pantalla ? `Pantalla: ${contexto.pantalla}` : undefined,
  ].filter((l): l is string => l !== undefined)
  return `mailto:${CORREO_DE_SOPORTE}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(lineas.join('\n'))}`
}

/**
 * El enlace a WhatsApp con el mensaje ya escrito: el negocio y la pantalla, lo
 * mismo que el correo, para ayudar sin preguntar de vuelta. `null` si no hay
 * número de ayuda.
 */
export function enlaceDeWhatsappDeSoporte(contexto: ContextoDeAyuda = {}, numero = whatsappDeSoporte()): string | null {
  if (numero === null) return null
  const lineas = [
    'Hola, necesito ayuda con HiGestio:',
    '',
    contexto.negocio ? `Negocio: ${contexto.negocio}` : undefined,
    contexto.subdominio ? `Dirección: ${contexto.subdominio}.higestio.com` : undefined,
    contexto.pantalla ? `Pantalla: ${contexto.pantalla}` : undefined,
  ].filter((l): l is string => l !== undefined)
  return `https://wa.me/${numero}?text=${encodeURIComponent(lineas.join('\n'))}`
}
