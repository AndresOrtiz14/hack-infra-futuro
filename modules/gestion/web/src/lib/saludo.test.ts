import { describe, expect, it } from 'vitest'
import { saludoDelResumen } from './saludo'

describe('el saludo del Resumen', () => {
  it('saluda por el primer nombre, después del buenas noches', () => {
    expect(saludoDelResumen(21, 'Carolina Pérez')).toBe('Buenas noches, Carolina')
  })

  it('según la hora: días hasta las 12, tardes hasta las 20, noches después', () => {
    expect(saludoDelResumen(9, 'Ana')).toBe('Buenos días, Ana')
    expect(saludoDelResumen(12, 'Ana')).toBe('Buenas tardes, Ana')
    expect(saludoDelResumen(19, 'Ana')).toBe('Buenas tardes, Ana')
    expect(saludoDelResumen(20, 'Ana')).toBe('Buenas noches, Ana')
  })

  it('SIN NOMBRE queda el saludo solo, sin una coma colgando', () => {
    expect(saludoDelResumen(21, null)).toBe('Buenas noches')
    expect(saludoDelResumen(21, undefined)).toBe('Buenas noches')
    expect(saludoDelResumen(21, '   ')).toBe('Buenas noches')
  })

  it('no le importan los espacios de sobra', () => {
    expect(saludoDelResumen(9, '  Luis   Soto ')).toBe('Buenos días, Luis')
  })
})
