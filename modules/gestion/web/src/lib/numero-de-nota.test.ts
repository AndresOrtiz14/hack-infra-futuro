import { describe, expect, it } from 'vitest'
import { numeroDeNota } from './numero-de-nota'

describe('El número de una nota de crédito', () => {
  it('con el mismo prefijo que la boleta que corrige', () => {
    expect(numeroDeNota(1)).toBe('N° 1')
  })

  it('la que no se emitió todavía no tiene número', () => {
    expect(numeroDeNota(null)).toBe('sin emitir')
  })
})
