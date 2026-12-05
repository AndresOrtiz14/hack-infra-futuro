import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { QueEsEsto } from './QueEsEsto'

describe('¿Qué es esto?', () => {
  it('cerrado muestra solo la pregunta, con el nombre de la palabra', () => {
    const html = renderToStaticMarkup(createElement(QueEsEsto, { termino: 'caf' }))
    expect(html).toContain('¿Qué es el CAF?')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('paquete de folios')
  })
})
