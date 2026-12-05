import { afterEach, describe, expect, it, vi } from 'vitest'
import { olvidarPrecargas, precargar, tomarPrecarga, VIGENCIA_DE_LA_PRECARGA_MS } from './precarga'

afterEach(() => olvidarPrecargas())

describe('lo que se pide apenas arranca', () => {
  it('quien llega después toma el pedido que ya iba en camino, sin pedir otro', async () => {
    const pedir = vi.fn(() => Promise.resolve('el local'))
    precargar('local', pedir, 1_000)
    const otroPedido = vi.fn(() => Promise.resolve('otro'))
    expect(await tomarPrecarga('local', otroPedido, 1_200)).toBe('el local')
    expect(pedir).toHaveBeenCalledTimes(1)
    expect(otroPedido).not.toHaveBeenCalled()
  })

  it('se toma una sola vez: la segunda va a la red', async () => {
    precargar('local', () => Promise.resolve('precargado'), 0)
    await tomarPrecarga('local', () => Promise.resolve('nuevo'), 0)
    expect(await tomarPrecarga('local', () => Promise.resolve('nuevo'), 0)).toBe('nuevo')
  })

  it('una precarga vieja no sirve', async () => {
    precargar('local', () => Promise.resolve('de hace rato'), 0)
    expect(await tomarPrecarga('local', () => Promise.resolve('nuevo'), VIGENCIA_DE_LA_PRECARGA_MS + 1)).toBe('nuevo')
  })

  it('sin precarga, pide como siempre', async () => {
    expect(await tomarPrecarga('nada', () => Promise.resolve('de la red'))).toBe('de la red')
  })

  it('si la precarga falló, quien la toma recibe el mismo error', async () => {
    precargar('local', () => Promise.reject(new Error('sin red')), 0)
    await expect(tomarPrecarga('local', () => Promise.resolve('nuevo'), 0)).rejects.toThrow('sin red')
  })

  it('al cerrar la sesión se olvida lo precargado', async () => {
    precargar('local', () => Promise.resolve('de la sesión anterior'), 0)
    olvidarPrecargas()
    expect(await tomarPrecarga('local', () => Promise.resolve('nuevo'), 0)).toBe('nuevo')
  })
})
