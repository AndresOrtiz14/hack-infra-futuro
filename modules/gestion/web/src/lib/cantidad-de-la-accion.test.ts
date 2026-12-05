import { describe, expect, it } from 'vitest'
import { conDetalle } from '../api/error-con-detalle'
import { avisoDeLaCantidad, esRecuentoSinCambio, recuentoCoincide } from './cantidad-de-la-accion'

describe('lo que se escribe en Llegó mercadería, Merma y Recontar', () => {
  it('el cero en una llegada o una merma se avisa en la pantalla, sin ir al servidor', () => {
    expect(avisoDeLaCantidad('entrada', 0)).toMatch(/más que cero/)
    expect(avisoDeLaCantidad('merma', 0)).toMatch(/más que cero/)
    expect(avisoDeLaCantidad('entrada', 3)).toBeNull()
  })

  it('recontar en cero sí vale: se acabó', () => {
    expect(avisoDeLaCantidad('ajuste', 0)).toBeNull()
  })

  it('recontar el mismo número que dice el sistema coincide, y no es un error', () => {
    expect(recuentoCoincide('ajuste', 12, 12)).toBe(true)
    expect(recuentoCoincide('ajuste', 11, 12)).toBe(false)
    expect(recuentoCoincide('entrada', 12, 12)).toBe(false)
  })

  it('reconoce el "sin cambio" del servidor nuevo y el error del servidor de antes', () => {
    expect(esRecuentoSinCambio({ resultado: 'sin-cambio' })).toBe(true)
    expect(esRecuentoSinCambio(conDetalle(new Error('El stock ya está en 12'), 409, 'AJUSTE_SIN_CAMBIO'))).toBe(true)
    expect(esRecuentoSinCambio({ resultado: 'registrado' })).toBe(false)
    expect(esRecuentoSinCambio(new Error('otra cosa'))).toBe(false)
  })
})
