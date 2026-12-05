import { afterEach, describe, expect, it, vi } from 'vitest'
import { RespuestaConError } from '../api/errores'
import { mostradorApi } from '../api/mostrador'
import { autorizarVenderSinBoleta, pideClaveParaVenderSinBoleta } from './vender-sin-boleta'

/**
 * VENDER SIN BOLETA PIDE LA CLAVE DE UN ADMINISTRADOR, SI EL NEGOCIO EMITE.
 *
 * "Interno" se elegía con un toque, cualquier cajero, y era una venta sin
 * boleta en un negocio que emite con el SII.
 */
describe('elegir Interno', () => {
  it('EN EL NEGOCIO QUE EMITE CON EL SII PIDE LA CLAVE de un administrador', () => {
    expect(pideClaveParaVenderSinBoleta('ticket', true, null)).toBe(true)
  })

  it('con la autorización en la mano no la vuelve a pedir', () => {
    expect(pideClaveParaVenderSinBoleta('ticket', true, 'aut-1')).toBe(false)
  })

  it('en el negocio que no emite con el SII sigue como siempre', () => {
    expect(pideClaveParaVenderSinBoleta('ticket', false, null)).toBe(false)
  })

  it('la boleta y la factura no piden nada', () => {
    expect(pideClaveParaVenderSinBoleta('boleta', true, null)).toBe(false)
    expect(pideClaveParaVenderSinBoleta('factura', true, null)).toBe(false)
  })
})

describe('la autorización', () => {
  afterEach(() => vi.restoreAllMocks())

  it('trae el id que va con la venta', async () => {
    vi.spyOn(mostradorApi, 'autorizarInterno').mockResolvedValue({ autorizado: true, autorizacionId: 'aut-1' })
    expect(await autorizarVenderSinBoleta('la-del-jefe')).toBe('aut-1')
  })

  it('con una clave que no es de administrador, falla y no se vende sin boleta', async () => {
    vi.spyOn(mostradorApi, 'autorizarInterno').mockRejectedValue(
      new RespuestaConError('Esa no es una clave de administrador', 409, { code: 'CLAVE_INCORRECTA' }),
    )
    await expect(autorizarVenderSinBoleta('la-mia')).rejects.toThrow('Esa no es una clave de administrador')
  })

  it('un servidor de antes, que no la conoce (404) ni la exige, deja vender como antes', async () => {
    vi.spyOn(mostradorApi, 'autorizarInterno').mockRejectedValue(new RespuestaConError('No encontrado', 404, null))
    expect(await autorizarVenderSinBoleta('la-del-jefe')).toBeNull()
  })
})
