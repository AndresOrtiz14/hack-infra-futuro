import { describe, expect, it } from 'vitest'
import { diaHabilAnterior, porcentajeConComa, porcentajeDeComision } from './abono-de-tarjeta'

describe('el abono de Transbank', () => {
  it('propone el día hábil anterior al abono, no el mismo día', () => {
    expect(diaHabilAnterior('2026-09-16')).toBe('2026-09-15') // miércoles: el martes
    expect(diaHabilAnterior('2026-09-14')).toBe('2026-09-11') // lunes: el viernes
  })

  it('el porcentaje de comisión va con coma', () => {
    expect(porcentajeDeComision(5005, 45100)).toBe('11,1%')
    expect(porcentajeDeComision(0, 0)).toBeNull()
    expect(porcentajeConComa(2.35)).toBe('2,4%')
  })
})
