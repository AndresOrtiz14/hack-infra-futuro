import { describe, expect, it } from 'vitest'
import { cifrasDeLoVendido } from './cifras-de-lo-vendido'

describe('lo vendido en Reportes resta las devoluciones (28-11-2026)', () => {
  // El día de la prueba en vivo: 8 ventas por $40.909 y dos notas por $3.680.
  const dia = { documentos: 8, neto: 34_378, iva: 6_531, total: 40_909, devuelto: 3_680, ivaDevuelto: 588 }

  it('dice lo mismo que el Resumen y Mis ventas, con el IVA después de las notas', () => {
    const c = cifrasDeLoVendido(dia)
    expect(c.vendido).toBe(37_229)
    expect(c.nota).toBe('IVA $5.943 · $40.909 antes de devoluciones')
    expect(c.promedio).toBe(4_654)
  })

  it('sin devoluciones, la de siempre', () => {
    const c = cifrasDeLoVendido({ ...dia, devuelto: 0, ivaDevuelto: 0 })
    expect(c.vendido).toBe(40_909)
    expect(c.nota).toBe('IVA $6.531')
  })

  it('con un servidor que no manda el IVA de las notas, dice de qué es el IVA', () => {
    const { ivaDevuelto: _, ...deAntes } = dia
    expect(cifrasDeLoVendido(deAntes).nota).toBe('$40.909 e IVA $6.531 antes de devoluciones')
  })
})

/**
 * LA GARANTÍA DEL CASCO NO ES VENTA (#30 de la lista del 29-11). El caso del
 * servidor: dos bebidas de $1.190 con dos cascos de $300, y una nota que
 * devuelve un casco.
 */
describe('la garantía de los cascos sale de lo vendido', () => {
  const conCascos = { documentos: 1, neto: 2_600, iva: 380, total: 2_980, devuelto: 300, ivaDevuelto: 0, garantiaEnvases: 600, garantiaDevuelta: 300 }

  it('vendido son las dos bebidas; la garantía va aparte, neta de lo devuelto', () => {
    const c = cifrasDeLoVendido(conCascos)
    expect(c.vendido).toBe(2_380)
    expect(c.devuelto).toBe(0)
    expect(c.enGarantia).toBe(300)
    expect(c.promedio).toBe(2_380)
  })

  it('un servidor de antes no manda la garantía: todo queda como antes', () => {
    const { garantiaEnvases: _g, garantiaDevuelta: _d, ...deAntes } = conCascos
    const c = cifrasDeLoVendido(deAntes)
    expect(c.vendido).toBe(2_680)
    expect(c.enGarantia).toBe(0)
  })
})
