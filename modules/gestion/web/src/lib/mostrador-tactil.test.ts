import { describe, expect, it } from 'vitest'
import { cuantasUltimasVentas, ofrecerVenderSinCodigo } from './mostrador-tactil'

describe('el mostrador en tablet y celular', () => {
  it('debajo de la cuenta se ve solo la última venta, para reimprimirla', () => {
    expect(cuantasUltimasVentas(true)).toBe(1)
    expect(cuantasUltimasVentas(false)).toBe(4)
  })

  it('si lo escrito no aparece, se ofrece venderlo sin código', () => {
    expect(ofrecerVenderSinCodigo({ escrito: 'bolsa de hielo', coincidencias: 0, sinConexion: false })).toBe(true)
  })

  it('no se ofrece con el buscador vacío, con coincidencias ni sin conexión', () => {
    expect(ofrecerVenderSinCodigo({ escrito: '  ', coincidencias: 0, sinConexion: false })).toBe(false)
    expect(ofrecerVenderSinCodigo({ escrito: 'fideos', coincidencias: 3, sinConexion: false })).toBe(false)
    expect(ofrecerVenderSinCodigo({ escrito: 'fideos', coincidencias: 0, sinConexion: true })).toBe(false)
  })

  it('una etiqueta de la balanza no se ofrece como producto sin código', () => {
    expect(
      ofrecerVenderSinCodigo({ escrito: '2012340012345', coincidencias: 0, sinConexion: false, esEtiquetaDeBalanza: true }),
    ).toBe(false)
  })
})

describe('el vistazo no le come el alto a la grilla', () => {
  it('en una pantalla alta van las cuatro de siempre', () => {
    expect(cuantasUltimasVentas(false, 56)).toBe(4)
  })

  it('en un notebook bajo (o con letra muy grande) quedan dos', () => {
    // 1366x900 con letra muy grande: 900 / 20 px = 45 letras de alto.
    expect(cuantasUltimasVentas(false, 45)).toBe(2)
    expect(cuantasUltimasVentas(false, 50.9)).toBe(2)
  })

  it('en una pantalla muy baja, una sola: lo que se pide es "¿me lo reimprime?"', () => {
    expect(cuantasUltimasVentas(false, 40)).toBe(1)
  })

  it('sin saber el alto, las de siempre: nunca esconde por las dudas', () => {
    expect(cuantasUltimasVentas(false, undefined)).toBe(4)
  })

  it('en tablet y celular sigue siendo una sola, mida lo que mida', () => {
    expect(cuantasUltimasVentas(true, 56)).toBe(1)
  })
})
