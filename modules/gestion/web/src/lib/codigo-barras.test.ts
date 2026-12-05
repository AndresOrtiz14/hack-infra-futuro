import { describe, expect, it } from 'vitest'
import { esCodigoDeBarras, formasDelCodigo } from './codigo-barras'

/**
 * Lo que se protege: que un código escaneado NO termine de nombre del producto,
 * y que un texto tipeado NO termine de código.
 */
describe('esCodigoDeBarras', () => {
  it('un EAN-13 de fábrica es código', () => {
    expect(esCodigoDeBarras('7801234567890')).toBe(true)
  })

  it('un EAN-8 también: los productos chicos lo usan', () => {
    expect(esCodigoDeBarras('78012345')).toBe(true)
  })

  it('un código interno corto del propio comerciante también', () => {
    // El que se inventa para la fruta o el pan, que no viene de fábrica.
    expect(esCodigoDeBarras('100234')).toBe(true)
  })

  it('lo que el cajero tipeó buscando NO es código', () => {
    expect(esCodigoDeBarras('queso')).toBe(false)
    expect(esCodigoDeBarras('Coca Cola 1.5L')).toBe(false)
  })

  it('un número corto tampoco: es una búsqueda, no un código', () => {
    // Alguien buscando "1500" busca por precio o por gramaje, no escaneó nada.
    expect(esCodigoDeBarras('1500')).toBe(false)
  })

  it('los espacios de los costados no lo desarman', () => {
    expect(esCodigoDeBarras('  7801234567890  ')).toBe(true)
  })

  it('un código con letras o guiones no lo es: la pistola manda dígitos', () => {
    expect(esCodigoDeBarras('780-123456')).toBe(false)
    expect(esCodigoDeBarras('ABC123456')).toBe(false)
  })

  it('vacío no es nada', () => {
    expect(esCodigoDeBarras('')).toBe(false)
    expect(esCodigoDeBarras('   ')).toBe(false)
  })
})

describe('el UPC-A y su EAN-13 son el mismo código', () => {
  it('el de 12 encuentra al de 13 con cero adelante, y al revés', () => {
    expect(formasDelCodigo('049000028911')).toEqual(['049000028911', '0049000028911'])
    expect(formasDelCodigo('0049000028911')).toEqual(['0049000028911', '049000028911'])
  })

  it('un EAN-13 de fábrica o un código interno quedan como están', () => {
    expect(formasDelCodigo('7801610001196')).toEqual(['7801610001196'])
    expect(formasDelCodigo(' PAN01 ')).toEqual(['pan01'])
  })
})
