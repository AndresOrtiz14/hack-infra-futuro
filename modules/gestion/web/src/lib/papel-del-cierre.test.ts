import { describe, expect, it } from 'vitest'
import { levantarAlCerrar, otrasSalidasDelTurno } from './papel-del-cierre'

describe('el papel del cierre', () => {
  it('explica lo que salió y no es un retiro: $11.500 salidos con $1.500 de retiros son $10.000 de otras salidas', () => {
    expect(otrasSalidasDelTurno(11500, 1500)).toBe(10000)
    expect(otrasSalidasDelTurno(1500, 1500)).toBe(0)
  })
})

describe('cuánto levantar al cerrar', () => {
  it('lo contado menos el fondo fijo; sin fondo fijo o sin sobrante, nada', () => {
    expect(levantarAlCerrar(85000, 20000)).toBe(65000)
    expect(levantarAlCerrar(15000, 20000)).toBe(0)
    expect(levantarAlCerrar(85000, null)).toBe(0)
    expect(levantarAlCerrar(null, 20000)).toBe(0)
  })
})
