import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * LA PANTALLA DE REGISTRO, DIBUJADA DE VERDAD.
 *
 * Con `renderToStaticMarkup`, igual que `Login.test.tsx`: sin navegador y sin
 * efectos, así que se ve la pantalla tal como la abre la persona. Lo que se
 * prueba es lo que llega por la dirección, desde la vitrina o desde un enlace
 * viejo, que es lo que puede romperla antes de que alguien escriba nada.
 */

async function elRegistroDesde(direccion: string): Promise<string> {
  const { AuthProvider } = await import('../lib/auth')
  const { Registro } = await import('./Registro')
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [direccion] },
      createElement(AuthProvider, null, createElement(Registro)),
    ),
  )
}

describe('Registro', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('window', { location: { hostname: 'localhost', origin: 'http://localhost' } })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // 24-10-2026: el rubro ya no se elige en los datos; viene en las preguntas.
  it('los datos ya no piden el rubro, y avisan que después vienen unas preguntas cortas', async () => {
    const html = await elRegistroDesde('/registro')
    expect(html).not.toContain('id="rubro"')
    expect(html).toContain('Después te hacemos unas preguntas cortas sobre tu negocio')
  })

  it('ya no se elige plan: no hay selector ni precios en los datos', async () => {
    const html = await elRegistroDesde('/registro')

    expect(html).not.toContain('id="plan"')
    expect(html).not.toMatch(/59\.990|154\.990|Pyme/)
  })

  it.each(['/registro?plan=pyme&rubro=botilleria', '/registro?plan=pro', '/registro?plan=inventado'])(
    'un enlace viejo como %s abre la pantalla igual, sin selector',
    async (ruta) => {
      const html = await elRegistroDesde(ruta)

      expect(html).not.toContain('id="plan"')
      expect(html).toContain('Seguir')
    },
  )

  it('abre con la casilla de los términos sin marcar y el botón de crear apagado', async () => {
    const html = await elRegistroDesde('/registro')

    const casilla = /<input[^>]*id="terminos"[^>]*>/.exec(html)?.[0] ?? ''
    expect(casilla).toContain('type="checkbox"')
    expect(casilla).not.toContain('checked')
    expect(html).toContain('href="/terminos"')
    expect(html).toContain('href="/privacidad"')
    expect(html).toMatch(/<button disabled=""[^>]*>Seguir<\/button>/)
  })
})
