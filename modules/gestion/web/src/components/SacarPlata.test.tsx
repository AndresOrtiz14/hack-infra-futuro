import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/caja', () => ({ cajaApi: { categoriasDeGasto: () => Promise.resolve([]) } }))

/**
 * SACAR PLATA, DIBUJADO DE VERDAD: un solo botón que pregunta a dónde va, y a
 * ciegas sin decir cuánto hay en el cajón.
 */
async function dibujar(props: { aCiegas: boolean; inicial?: 'gasto' | 'cuenta' | 'retiro' | null }): Promise<string> {
  const { SacarPlata } = await import('./SacarPlata')
  return renderToStaticMarkup(
    createElement(SacarPlata, {
      caja: { id: 'caja', nombre: 'Caja' },
      hayEnElCajon: 37500,
      destinos: [],
      onClose: () => {},
      onListo: () => {},
      ...props,
    }),
  )
}

describe('Sacar plata', () => {
  it('primero pregunta a dónde va: un gasto, otra cuenta u otro retiro', async () => {
    const html = await dibujar({ aCiegas: false })
    expect(html).toContain('¿A dónde va la plata?')
    expect(html).toContain('Pagar un gasto del negocio')
    expect(html).toContain('Pasarla a otra cuenta')
    expect(html).toContain('Otro retiro')
  })

  it('a ciegas no dice cuánto hay en el cajón; al administrador sí', async () => {
    expect(await dibujar({ aCiegas: true, inicial: 'retiro' })).not.toContain('37.500')
    expect(await dibujar({ aCiegas: false, inicial: 'retiro' })).toContain('37.500')
  })
})
