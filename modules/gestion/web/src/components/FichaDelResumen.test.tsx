import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { FichaDelResumen } from './FichaDelResumen'

const dibujar = (a: string | null) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(FichaDelResumen, { titulo: 'Gastos del mes', a, children: createElement('div', null, '$12.000') }),
    ),
  )

describe('las fichas de arriba del Resumen', () => {
  it('LLEVAN A SU PANTALLA: parecían botones y no llevaban a ningún lado', () => {
    const html = dibujar('/gastos')
    expect(html).toContain('href="/gastos"')
    expect(html).toContain('>Gastos del mes</span>')
    expect(html).toContain('$12.000')
  })

  it('se tocan en cualquier parte: el enlace del título se estira sobre toda la ficha', () => {
    const html = dibujar('/caja')
    expect(html).toContain('after:absolute')
    expect(html).toContain('after:inset-0')
    expect(html).toMatch(/class="[^"]*relative[^"]*"/)
  })

  it('SIN PERMISO para esa pantalla no hay enlace: no se ofrece una puerta que no abre', () => {
    const html = dibujar(null)
    expect(html).not.toContain('<a ')
    expect(html).toContain('Gastos del mes')
  })
})
