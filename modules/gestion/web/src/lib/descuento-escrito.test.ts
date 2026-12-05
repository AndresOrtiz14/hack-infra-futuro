import { describe, expect, it } from 'vitest'
import { pesosDelDescuento, porcentajeEscrito, teclearDescuento } from './descuento-escrito'

/**
 * "10%" EN EL DESCUENTO ES EL DIEZ POR CIENTO, NO DIEZ PESOS (#8 de la lista
 * del 29-11-2026). El campo botaba el "%" y la cajera rebajaba $10 creyendo que
 * hacía el 10%.
 */
describe('el descuento escrito del renglón', () => {
  it('"10%" de un renglón de $2.400 son $240, no $10', () => {
    expect(pesosDelDescuento('10%', 2400)).toBe(240)
    expect(pesosDelDescuento('10 %', 2400)).toBe(240)
  })

  it('el porcentaje con decimales se redondea al peso', () => {
    expect(pesosDelDescuento('12,5%', 1990)).toBe(249)
    expect(porcentajeEscrito('12,5%')).toBe(12.5)
  })

  it('sin "%" son pesos, como siempre', () => {
    expect(pesosDelDescuento('10', 2400)).toBe(10)
    expect(pesosDelDescuento('1.500', 2400)).toBe(1500)
    expect(porcentajeEscrito('1.500')).toBeNull()
  })

  it('nunca rebaja más de lo que vale el renglón ni menos que cero', () => {
    expect(pesosDelDescuento('150%', 2400)).toBe(2400)
    expect(pesosDelDescuento('9.999', 2400)).toBe(2400)
    expect(pesosDelDescuento('', 2400)).toBe(0)
    expect(pesosDelDescuento('%', 2400)).toBe(0)
  })

  it('al teclear, el "%" se queda a la vista en vez de borrarse', () => {
    expect(teclearDescuento('10%')).toEqual({ texto: '10%', valor: '10%' })
    expect(teclearDescuento('%')).toEqual({ texto: '%', valor: '' })
    expect(teclearDescuento('1500')).toEqual({ texto: '1.500', valor: '1500' })
  })
})
