import { describe, expect, it } from 'vitest'
import { hayQueElegirLocal } from './local-para-operar'

const dos = [
  { id: 'a', nombre: 'Centro' },
  { id: 'b', nombre: 'Playa' },
]

describe('hayQueElegirLocal', () => {
  it('PIDE elegir en "Todos los locales" con más de un local', () => {
    expect(hayQueElegirLocal({ alcance: 'consolidado', disponibles: dos })).toBe(true)
  })

  it('no pide nada parado en un local', () => {
    expect(hayQueElegirLocal({ alcance: 'una', disponibles: dos })).toBe(false)
  })

  it('no pide nada con un solo local ni sin saber el local', () => {
    expect(hayQueElegirLocal({ alcance: 'consolidado', disponibles: [dos[0]] })).toBe(false)
    expect(hayQueElegirLocal(null)).toBe(false)
  })
})
