import { describe, expect, it } from 'vitest'
import { cantidad } from './format'

describe('Una cantidad en pantalla', () => {
  it('con coma y su unidad cuando es por peso o volumen', () => {
    expect(cantidad(1.5, 'kg')).toBe('1,5 kg')
    expect(cantidad(1.75, 'kg')).toBe('1,75 kg')
  })

  it('lo que se vende por unidad va sin unidad', () => {
    expect(cantidad(9, 'un')).toBe('9')
    expect(cantidad(9)).toBe('9')
    expect(cantidad(3, 'UN')).toBe('3')
  })

  it('medio kilo se lee como medio kilo, no como media unidad', () => {
    expect(cantidad(0.5, 'kg')).toBe('0,5 kg')
  })

  it('no inventa decimales', () => {
    expect(cantidad(2, 'kg')).toBe('2 kg')
  })
})
