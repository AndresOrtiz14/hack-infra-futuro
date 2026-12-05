import { describe, expect, it } from 'vitest'
import { ABRIR_LA_CAJA_DESDE_VENDER, destinoTrasAbrirLaCaja } from './volver-a-vender'

describe('destinoTrasAbrirLaCaja', () => {
  it('si se llegó desde Vender, al abrir se vuelve a Vender', () => {
    const search = ABRIR_LA_CAJA_DESDE_VENDER.slice(ABRIR_LA_CAJA_DESDE_VENDER.indexOf('?'))
    expect(destinoTrasAbrirLaCaja(search)).toBe('/pos')
  })

  it('si se entró a Caja por el menú, se queda en Caja', () => {
    expect(destinoTrasAbrirLaCaja('')).toBeNull()
    expect(destinoTrasAbrirLaCaja('?volver=otra')).toBeNull()
  })

  it('si abrió con otro monto que el contado, se queda en Caja para revisarlo', () => {
    const search = ABRIR_LA_CAJA_DESDE_VENDER.slice(ABRIR_LA_CAJA_DESDE_VENDER.indexOf('?'))
    expect(destinoTrasAbrirLaCaja(search, false)).toBeNull()
  })
})
