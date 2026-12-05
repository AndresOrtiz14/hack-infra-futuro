import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL LOGIN CUANDO ESTA INSTALACIÓN NO MANDA CORREOS.
 *
 * Se dibuja con `renderToStaticMarkup`, sin navegador. Acá no se prueba el
 * login entero: se prueba lo único que este cambio le toca, que es qué se le
 * ofrece a quien olvidó su contraseña. Es la pantalla donde está parado el
 * dueño que no puede entrar, y de la que ya no sale ningún enlace a
 * /olvide-mi-clave, así que lo que diga acá es todo lo que va a leer.
 */

/** La pantalla, ya sabiendo lo del correo (como si se acabara de abrir el sitio). */
async function elLoginSabiendo(hayCorreo: boolean): Promise<string> {
  vi.stubGlobal(
    'fetch',
    async () => ({ ok: true, json: async () => ({ correo: hayCorreo }) }) as unknown as Response,
  )
  const { preguntarSiHayCorreo } = await import('../lib/hay-correo')
  await preguntarSiHayCorreo()
  const { AuthProvider } = await import('../lib/auth')
  const { Login } = await import('./Login')
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(Login))),
  )
}

describe('Login', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('window', { location: { hostname: 'localhost', origin: 'http://localhost' } })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('SIN CORREO le dice qué hacer, incluso si el administrador es él mismo', async () => {
    // El negocio de don Claudio tiene dos usuarios y el administrador es él:
    // "pídele a un administrador" lo deja hablando solo.
    const { SI_ERES_TU_EL_ADMINISTRADOR } = await import('../lib/hay-correo')
    const { CORREO_DE_SOPORTE } = await import('../lib/soporte')
    const [antesDelCorreo, despuesDelCorreo] = SI_ERES_TU_EL_ADMINISTRADOR.split(CORREO_DE_SOPORTE)

    const html = await elLoginSabiendo(false)

    expect(html).not.toContain('Recupérala por correo')
    expect(html).toContain('te ponga una clave nueva desde Usuarios')
    expect(html).toContain(antesDelCorreo)
    // La dirección es un enlace que abre el correo ya armado.
    expect(html).toContain(`>${CORREO_DE_SOPORTE}</a>${despuesDelCorreo}`)
    expect(html).toContain(`href="mailto:${CORREO_DE_SOPORTE}`)
  })

  it('CON CORREO andando, el enlace de siempre sigue donde estaba', async () => {
    const html = await elLoginSabiendo(true)

    expect(html).toContain('Recupérala por correo')
    expect(html).toContain('href="/olvide-mi-clave"')
  })
})
