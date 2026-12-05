import { describe, expect, it } from 'vitest'
import {
  CAUSAS_DE_LA_MERMA,
  LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS,
  accionesDeUnProducto,
  avisoDeLaCausa,
  comoSeAnotaLaMerma,
  lasAccionesVanEnUnMenu,
} from './acciones-de-la-fila'

describe('Las acciones de cada producto en Stock', () => {
  it('con letra normal van sueltas en la fila, como siempre', () => {
    expect(lasAccionesVanEnUnMenu('normal')).toBe(false)
  })

  it('con letra grande o muy grande van en un menú, para que la fila no se parta en dos', () => {
    expect(lasAccionesVanEnUnMenu('grande')).toBe(true)
    expect(lasAccionesVanEnUnMenu('muy-grande')).toBe(true)
  })

  it('el menú trae las mismas acciones de la fila, con la de todos los días primero', () => {
    const acciones = accionesDeUnProducto()
    expect(acciones.map((a) => a.tipo)).toEqual(['entrada', 'ajuste', 'merma', 'historial'])
    expect(acciones[0]).toMatchObject({ texto: 'Sumar stock sin factura', tono: 'acento' })
  })

  it('sumar stock no se llama como la compra, y avisa que lo que trae factura va en Compras (#103)', () => {
    // Las dos se llamaban "Llegó mercadería": el camión anotado en Stock y
    // cargado en la noche en Compras entraba dos veces.
    expect(accionesDeUnProducto().map((a) => a.texto)).not.toContain('Llegó mercadería')
    expect(LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS).toMatch(/cárgala en Compras/)
    expect(LO_QUE_TRAE_FACTURA_VA_EN_COMPRAS).toMatch(/entra dos veces/)
  })

  it('"Salió" y "Se perdió" son un solo botón, "Merma"', () => {
    const textos = accionesDeUnProducto().map((a) => a.texto)
    expect(textos).toEqual(['Sumar stock sin factura', 'Recontar', 'Merma', 'Historial'])
    expect(textos).not.toContain('Salió')
    expect(textos).not.toContain('Se perdió')
  })
})

describe('Cómo se anota la merma', () => {
  it('con el módulo de merma, con su motivo propio: se valoriza y aparece en lo perdido', () => {
    expect(comoSeAnotaLaMerma(true)).toBe('merma')
  })

  it('sin el módulo, como la salida a mano de siempre', () => {
    expect(comoSeAnotaLaMerma(false)).toBe('ajuste_manual')
  })
})

/** La merma dice por qué (revisión del 28-11-2026, #113). */
describe('por qué salió la merma', () => {
  it('se elige de la lista que acepta el servidor', () => {
    expect(CAUSAS_DE_LA_MERMA.map((c) => c.valor)).toEqual(['vencido', 'roto', 'robo', 'consumo', 'otro'])
  })

  it('sin elegir no se manda, y lo dice', () => {
    expect(avisoDeLaCausa('')).toMatch(/Elige por qué salió/)
    expect(avisoDeLaCausa('se lo llevó el gato')).not.toBeNull()
    expect(avisoDeLaCausa('roto')).toBeNull()
  })
})
