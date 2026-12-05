import { describe, expect, it } from 'vitest'
import { avisoDeCorte } from './corte-del-reporte'

describe('el cartel de que la tabla de productos está cortada', () => {
  // El caso que rompía: 312 productos vendidos, 20 en pantalla y nada que lo
  // dijera. El dueño leía esa tabla como si fuera el catálogo entero.
  it('dice cuántos se muestran y cuántos hay', () => {
    expect(avisoDeCorte(20, 312)).toBe(
      'Mostrando los 20 que más vendieron, de 312 productos. El archivo los trae todos.',
    )
  })

  it('no dice nada cuando se muestran todos', () => {
    expect(avisoDeCorte(20, 20)).toBeNull()
    expect(avisoDeCorte(20, 7)).toBeNull()
    expect(avisoDeCorte(0, 0)).toBeNull()
  })

  // Un servidor anterior no manda el conteo. Inventar un "hay más" sin saberlo
  // sería cambiar una mentira por otra.
  it('sin el conteo del servidor, no se inventa nada', () => {
    expect(avisoDeCorte(20, undefined)).toBeNull()
  })
})
