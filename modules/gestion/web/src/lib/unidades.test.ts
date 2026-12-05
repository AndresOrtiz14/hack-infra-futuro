import { describe, expect, it } from 'vitest'
import { hayQuePreguntarElPeso, pesoParaMonto, renglonEnUnidadAlternativa, sePesaOMide } from './unidades'

/** Los mismos casos que el backend: si los dos no coinciden, el POS miente. */
describe('renglonEnUnidadAlternativa', () => {
  it('tres paltas de 0,25 kg son 0,75 kg', () => {
    expect(renglonEnUnidadAlternativa(3, 600, 0.25).cantidad).toBeCloseTo(0.75, 4)
  })

  it('el total es exacto: tres paltas a $600 son $1.800', () => {
    const r = renglonEnUnidadAlternativa(3, 600, 0.25)
    expect(r.precio * r.cantidad - r.descuento).toBe(1800)
  })

  it('el descuento nunca es negativo', () => {
    const r = renglonEnUnidadAlternativa(7, 500, 0.3)
    expect(r.descuento).toBeGreaterThanOrEqual(0)
  })

  it('cuando divide exacto no hay descuento que inventar', () => {
    expect(renglonEnUnidadAlternativa(2, 500, 0.5).descuento).toBe(0)
  })
})

describe('sePesaOMide', () => {
  it('kilos, litros y metros se escriben con decimales', () => {
    expect(sePesaOMide('kg')).toBe(true)
    expect(sePesaOMide(' KG ')).toBe(true)
    expect(sePesaOMide('lt')).toBe(true)
  })

  it('lo que se cuenta de a uno, no: una botella no se vende de a 0,1', () => {
    expect(sePesaOMide('un')).toBe(false)
    expect(sePesaOMide('Botella')).toBe(false)
    expect(sePesaOMide('')).toBe(false)
    expect(sePesaOMide(null)).toBe(false)
  })
})

describe('preguntar el peso al agregar', () => {
  it('lo que se pesa y nadie dijo cuánto, se pregunta', () => {
    expect(hayQuePreguntarElPeso('kg', false)).toBe(true)
    expect(hayQuePreguntarElPeso('kg', true)).toBe(false)
    expect(hayQuePreguntarElPeso('un', false)).toBe(false)
    expect(hayQuePreguntarElPeso('Botella', false)).toBe(false)
  })

  it('"dos mil de queso" a $11.990 el kilo son 0,167 kg', () => {
    expect(pesoParaMonto(2000, 11990)).toBe(0.167)
    expect(pesoParaMonto(5, 11990)).toBe(0.001)
    expect(pesoParaMonto(0, 11990)).toBe(0)
  })
})
