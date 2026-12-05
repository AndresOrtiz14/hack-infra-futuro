import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * LA PANTALLA DE "OLVIDÉ MI CONTRASEÑA", DIBUJADA DE VERDAD.
 *
 * Se dibuja con `renderToStaticMarkup`, que no necesita navegador: alcanza para
 * lo único que importa acá, que es si la persona tiene por dónde salir y qué se
 * le ofrece cuando el sistema no manda correos. Como no corren los efectos, el
 * estado que se ve es el inicial, que es justamente el que se quiere mirar.
 */

/** El mínimo de navegador que la pantalla toca al montarse. */
function unNavegador() {
  vi.stubGlobal('window', { location: { hostname: 'localhost' } })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
}

function dibujar(pantalla: FunctionComponent) {
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(pantalla)))
}

describe('OlvideMiClave', () => {
  beforeEach(() => {
    vi.resetModules()
    unNavegador()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('MIENTRAS PREGUNTA, la tarjeta igual tiene por dónde volver', async () => {
    // Es la única de las tres tarjetas que no lo tenía. Si la consulta se
    // demora, quien no puede entrar a su sistema se queda mirando "Un segundo."
    // sin más salida que el botón de atrás del navegador.
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
    const { OlvideMiClave } = await import('./OlvideMiClave')

    const html = dibujar(OlvideMiClave)

    expect(html).toContain('Un segundo.')
    expect(html).toContain('Volver a entrar')
    expect(html).toContain('href="/login"')
  })

  it('SIN CORREO, y siendo tú el administrador, la pantalla igual te da una puerta', async () => {
    vi.stubGlobal(
      'fetch',
      async () => ({ ok: true, json: async () => ({ correo: false }) }) as unknown as Response,
    )
    const { preguntarSiHayCorreo, SI_ERES_TU_EL_ADMINISTRADOR } = await import('../lib/hay-correo')
    const { CORREO_DE_SOPORTE } = await import('../lib/soporte')
    const [antesDelCorreo, despuesDelCorreo] = SI_ERES_TU_EL_ADMINISTRADOR.split(CORREO_DE_SOPORTE)
    // Como si se viniera del login, que ya preguntó: la pantalla no espera.
    expect(await preguntarSiHayCorreo()).toBe('no')
    const { OlvideMiClave } = await import('./OlvideMiClave')

    const html = dibujar(OlvideMiClave)

    expect(html).not.toContain('Un segundo.')
    expect(html).toContain('te ponga una clave nueva desde Usuarios')
    expect(html).toContain(antesDelCorreo)
    // La dirección es un enlace que abre el correo ya armado.
    expect(html).toContain(`>${CORREO_DE_SOPORTE}</a>${despuesDelCorreo}`)
    expect(html).toContain(`href="mailto:${CORREO_DE_SOPORTE}`)
    // Y una sola vez: el "¿Sigue sin llegar?" de cuando sí hay correo no se
    // suma acá, donde esa salida ya es la tarjeta entera.
    expect(html).not.toContain('¿Sigue sin llegar?')
    expect(html.split(`href="mailto:${CORREO_DE_SOPORTE}`)).toHaveLength(2)
    expect(html.match(/escríbenos/gi)).toHaveLength(1)
  })
})
