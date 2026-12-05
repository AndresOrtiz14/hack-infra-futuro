import { describe, expect, it } from 'vitest'
import { buscadorTrasCancelarAlta } from './cerrar-alta-del-mostrador'

describe('buscadorTrasCancelarAlta', () => {
  it('limpia el código que la pistola leyó y no estaba cargado', () => {
    expect(buscadorTrasCancelarAlta('7801234567890', '7801234567890')).toBe('')
    expect(buscadorTrasCancelarAlta('3*7801234567890', '7801234567890')).toBe('')
  })

  it('respeta lo escrito si el modal se abrió a mano', () => {
    expect(buscadorTrasCancelarAlta('pan', '')).toBe('pan')
    expect(buscadorTrasCancelarAlta('pan', null)).toBe('pan')
  })
})
