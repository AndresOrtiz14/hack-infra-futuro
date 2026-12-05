import { describe, expect, it } from 'vitest'
import { horaDelDibujo } from './hora-del-dibujo'

describe('la hora del almacén dibujado', () => {
  it('de día de 7 a 18, de tarde hasta las 20:30 y de noche el resto', () => {
    expect(horaDelDibujo(7)).toBe('dia')
    expect(horaDelDibujo(17.99)).toBe('dia')
    expect(horaDelDibujo(18)).toBe('tarde')
    expect(horaDelDibujo(20.49)).toBe('tarde')
    expect(horaDelDibujo(20.5)).toBe('noche')
    expect(horaDelDibujo(23.5)).toBe('noche')
    expect(horaDelDibujo(3)).toBe('noche')
    expect(horaDelDibujo(6.99)).toBe('noche')
  })
})
