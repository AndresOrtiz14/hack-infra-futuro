import { describe, expect, it } from 'vitest'
import { vigenciaDePromo } from './vigencia-de-promo'

describe('Cuándo corre una promoción', () => {
  it('sin fechas corre siempre', () => {
    expect(vigenciaDePromo(null, null)).toBe('Siempre')
  })

  it('con solo el término: "hasta el", en día-mes-año', () => {
    expect(vigenciaDePromo(null, '2026-09-18')).toBe('hasta el 18-09-2026')
  })

  it('con solo el inicio, y con las dos', () => {
    expect(vigenciaDePromo('2026-10-01', null)).toBe('desde el 01-10-2026')
    expect(vigenciaDePromo('2026-10-01', '2026-10-15')).toBe('del 01-10-2026 al 15-10-2026')
  })
})
