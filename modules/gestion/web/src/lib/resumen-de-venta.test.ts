import { describe, expect, it } from 'vitest'
import { resumenLineas } from './resumen-de-venta'

describe('El resumen de lo que llevó', () => {
  it('muestra los dos primeros renglones con su unidad y cuántos quedan', () => {
    const venta = {
      lineas: [
        { cantidad: 0.5, descripcion: 'Jamón pierna', unidadMedida: 'kg' },
        { cantidad: 3, descripcion: 'Galletas de vino 150 g', unidadMedida: 'un' },
        { cantidad: 1, descripcion: 'Cloro 1 L', unidadMedida: 'un' },
      ],
    }
    expect(resumenLineas(venta)).toBe('0,5 kg Jamón pierna · 3 Galletas de vino 150 g · más 1')
  })

  it('una venta vieja sin unidad sigue saliendo', () => {
    expect(resumenLineas({ lineas: [{ cantidad: 2, descripcion: 'Pan' }] })).toBe('2 Pan')
  })
})
