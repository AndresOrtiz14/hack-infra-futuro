import { describe, expect, it } from 'vitest'
import { hayQueCompactar, renglonAbierto } from './renglones-compactos'

describe('La cuenta entera a la vista en una pantalla baja (auditoría del 03-11-2026)', () => {
  it('en la tablet acostada (unos 235 px de lista) 4 renglones abiertos no caben: se compactan', () => {
    expect(hayQueCompactar(4, 235)).toBe(true)
  })

  it('si caben todos abiertos, van abiertos como siempre', () => {
    expect(hayQueCompactar(2, 400)).toBe(false)
    expect(hayQueCompactar(1, 60)).toBe(false)
  })

  it('sin alto conocido (el celular, donde la página crece) no se compacta', () => {
    expect(hayQueCompactar(6, 0)).toBe(false)
  })

  it('queda abierto el último agregado, o el que se tocó mientras siga en la cuenta', () => {
    expect(renglonAbierto(['a', 'b', 'c'], null)).toBe('c')
    expect(renglonAbierto(['a', 'b', 'c'], 'a')).toBe('a')
    expect(renglonAbierto(['b', 'c'], 'a')).toBe('c')
    expect(renglonAbierto([], null)).toBeNull()
  })
})
