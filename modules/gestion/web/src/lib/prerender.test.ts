import { describe, expect, it } from 'vitest'
import { comoArrancar, esLaPaginaDelServidor } from './prerender'

describe('comoArrancar', () => {
  it('sin HTML del servidor se dibuja como siempre, con o sin sesión', () => {
    expect(comoArrancar({ prerenderizada: undefined, haySesion: false })).toBe('dibujar')
    expect(comoArrancar({ prerenderizada: undefined, haySesion: true })).toBe('dibujar')
  })

  it('el visitante sin sesión hidrata lo que llegó dibujado', () => {
    expect(comoArrancar({ prerenderizada: '/', haySesion: false })).toBe('hidratar')
    expect(comoArrancar({ prerenderizada: '/terminos', haySesion: false })).toBe('hidratar')
  })

  it('el que ya es cliente no hidrata la vitrina: se tira y entra a su sistema', () => {
    expect(comoArrancar({ prerenderizada: '/', haySesion: true })).toBe('descartar-y-dibujar')
  })
})

describe('esLaPaginaDelServidor', () => {
  it('la página que llegó dibujada, en la primera entrada del historial', () => {
    expect(esLaPaginaDelServidor('/terminos', '/terminos', 0)).toBe(true)
    expect(esLaPaginaDelServidor('/terminos', '/terminos', undefined)).toBe(true)
  })

  it('no si se llegó navegando, ni si es otra página, ni sin HTML del servidor', () => {
    expect(esLaPaginaDelServidor('/terminos', '/terminos', 1)).toBe(false)
    expect(esLaPaginaDelServidor('/privacidad', '/terminos', 0)).toBe(false)
    expect(esLaPaginaDelServidor('/terminos', '/', 0)).toBe(false)
    expect(esLaPaginaDelServidor('/terminos', undefined, 0)).toBe(false)
  })
})
