import { describe, expect, it } from 'vitest'
import { conPalabrasNuevas } from './palabras-viejas-guardadas'

describe('conPalabrasNuevas', () => {
  it('lee lo grabado antes del 18-10 con las palabras de hoy', () => {
    expect(conPalabrasNuevas('Abono Transbank 01-10 al 15-10')).toBe('Depósito del banco 01-10 al 15-10')
    expect(conPalabrasNuevas('Reversa abono Transbank 01-10')).toBe('Reversa del depósito del banco 01-10')
    expect(conPalabrasNuevas('Comisión Transbank octubre')).toBe('Comisión de la máquina de tarjetas octubre')
    expect(conPalabrasNuevas('Levantada de caja')).toBe('Sacada a otra cuenta')
    expect(conPalabrasNuevas('Seña de encargo (torta)')).toBe('Abono de encargo (torta)')
    expect(conPalabrasNuevas('Seña ya cobrada del encargo (torta)')).toBe('Abono ya cobrado del encargo (torta)')
  })

  it('lo que el dueño escribió queda como lo escribió', () => {
    expect(conPalabrasNuevas('Levantada de caja para el banco')).toBe('Levantada de caja para el banco')
    expect(conPalabrasNuevas('pan')).toBe('pan')
  })
})
