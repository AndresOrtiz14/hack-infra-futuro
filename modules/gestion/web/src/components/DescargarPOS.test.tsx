import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { instaladoresEnOrden } from '../lib/descargar'
import { DescargarPOS } from './DescargarPOS'

/**
 * "DESCARGAR POS" EN LA CABECERA DE VENDER: un botón que abre Windows y Mac,
 * primero el del computador que está mirando, y solo en la pantalla de vender.
 */
describe('el orden de los instaladores', () => {
  it('primero el del computador que está mirando', () => {
    expect(instaladoresEnOrden('mac')).toEqual(['mac', 'windows'])
    expect(instaladoresEnOrden('windows')).toEqual(['windows', 'mac'])
  })

  it('sin saberlo, Windows primero: es lo que tienen casi todas las cajas', () => {
    expect(instaladoresEnOrden(null)).toEqual(['windows', 'mac'])
  })
})

describe('el botón', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(DescargarPOS)))

  it('dice Descargar POS y avisa que abre un menú', () => {
    expect(html).toContain('Descargar POS')
    expect(html).toContain('aria-haspopup="menu"')
  })

  it('arranca cerrado: las opciones aparecen recién al tocarlo', () => {
    expect(html).not.toContain('role="menu"')
  })
})

/**
 * SOLO EN VENDER. Se prueba leyendo el código (como `letra-de-la-cuenta.test.ts`),
 * porque el AppLayout no se monta en los tests.
 */
const FUENTES = import.meta.glob<string>('/src/components/AppLayout.tsx', { query: '?raw', import: 'default', eager: true })

describe('dónde aparece', () => {
  it('el AppLayout lo pone solo en /pos', () => {
    expect(FUENTES['/src/components/AppLayout.tsx']).toContain("pathname === '/pos' && <DescargarPOS />")
  })
})
