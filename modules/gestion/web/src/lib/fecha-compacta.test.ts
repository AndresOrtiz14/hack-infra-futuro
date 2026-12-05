import { describe, expect, it } from 'vitest'
import { fechaCompacta } from './format'

describe('La fecha compacta de una lista', () => {
  const hoy = new Date(2026, 8, 13)

  it('sin año si es de este año: en "este mes" el año sobra', () => {
    expect(fechaCompacta('2026-09-01', hoy)).toBe('01-09')
  })

  it('con año si es de otro: el arriendo de julio del año pasado no se confunde con el de este', () => {
    expect(fechaCompacta('2025-07-01', hoy)).toBe('01-07-2025')
  })
})
