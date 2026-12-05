import { describe, expect, it } from 'vitest'
import { PALETA_DE_MARCA } from './paleta'
import { contraste, revisarAcento } from './contraste'

/**
 * LA PALETA NO SE TOCA SIN MEDIR.
 *
 * Es todo el punto de tener una lista en vez de un selector libre: si alguien
 * agrega mañana un turquesa porque "queda lindo", el botón de cobrar deja de
 * leerse en la tablet de un local. Este test lo impide.
 */
describe('paleta de marca', () => {
  it('TODOS llevan texto blanco encima con el contraste mínimo', () => {
    const flojos = PALETA_DE_MARCA.filter((c) => contraste(c.hex, '#ffffff') < 4.5).map(
      (c) => `${c.nombre} (${c.hex}: ${contraste(c.hex, '#ffffff').toFixed(2)})`,
    )
    expect(flojos).toEqual([])
  })

  it('ninguno dispara el aviso de color ilegible', () => {
    const conAviso = PALETA_DE_MARCA.filter((c) => revisarAcento(c.hex).aviso !== '')
    expect(conAviso).toEqual([])
  })

  it('no hay dos veces el mismo color con distinto nombre', () => {
    const hex = PALETA_DE_MARCA.map((c) => c.hex.toLowerCase())
    expect(new Set(hex).size).toBe(hex.length)
  })

  it('todos son hex de seis dígitos, que es lo que espera el backend', () => {
    const malos = PALETA_DE_MARCA.filter((c) => !/^#[0-9a-f]{6}$/i.test(c.hex))
    expect(malos).toEqual([])
  })
})
