import { afterEach, describe, expect, it, vi } from 'vitest'
import { productosApi } from './productos'

/** #100 de la lista del 29-11: subir la planilla puede dejar los costos como están. */
describe('subir la lista de productos', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const urls: string[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ creados: 0, actualizados: 0, errores: 0, filas: [] }),
        } as unknown as Response
      }),
    )
    return urls
  }

  it('con "Dejar los costos como están" le pide al servidor que no los cambie', async () => {
    const urls = servidor()

    await productosApi.importar([{ nombre: 'Leche', precio: '1.290', costo: '800' }], { conservarCostos: true })
    await productosApi.importar([{ nombre: 'Leche', precio: '1.290', costo: '800' }])

    expect(urls).toEqual(['/api/productos/importar?costos=conservar', '/api/productos/importar'])
  })
})
