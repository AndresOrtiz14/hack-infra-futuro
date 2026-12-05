import { describe, expect, it } from 'vitest'
import { textoMientrasTraeElStock } from './carga-del-stock'

describe('lo que dice Stock mientras carga', () => {
  it('sin saber cuántos, dice qué hace', () => {
    expect(textoMientrasTraeElStock(null)).toBe('Trayendo tu stock…')
    expect(textoMientrasTraeElStock(0)).toBe('Trayendo tu stock…')
  })

  it('con el número, con punto de miles', () => {
    expect(textoMientrasTraeElStock(2149)).toBe('Trayendo el stock de tus 2.149 productos…')
    expect(textoMientrasTraeElStock(1)).toBe('Trayendo el stock de tu producto…')
  })
})
