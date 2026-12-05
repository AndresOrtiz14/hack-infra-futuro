import { describe, expect, it } from 'vitest'
import { barraDeLaCuenta, cobrarALaVista } from './barra-de-la-cuenta'

describe('La barra de la cuenta en celular', () => {
  it('aparece cuando hay productos y la cuenta quedó fuera de la pantalla', () => {
    expect(barraDeLaCuenta(3, false)).toBe('3 productos')
    expect(barraDeLaCuenta(1, false)).toBe('1 producto')
  })

  it('no aparece con la cuenta vacía: no hay nada que cobrar', () => {
    expect(barraDeLaCuenta(0, false)).toBeNull()
  })

  it('no aparece con la cuenta a la vista, para no tapar el botón Cobrar', () => {
    expect(barraDeLaCuenta(3, true)).toBeNull()
  })
})

describe('La barra se queda hasta que Cobrar se ve entero (auditoría del 03-11-2026)', () => {
  it('con solo el borde de la cuenta asomando, la barra sigue', () => {
    // 40 px de la cuenta a la vista no son Cobrar a la vista.
    expect(barraDeLaCuenta(2, cobrarALaVista({ intersectionRatio: 0 }))).toBe('2 productos')
    expect(barraDeLaCuenta(2, cobrarALaVista({ intersectionRatio: 0.4 }))).toBe('2 productos')
  })

  it('con Cobrar entero a la vista, se va', () => {
    expect(barraDeLaCuenta(2, cobrarALaVista({ intersectionRatio: 1 }))).toBeNull()
  })
})
