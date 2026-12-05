import { afterEach, describe, expect, it, vi } from 'vitest'
import { inventarioApi } from './inventario'

/** El historial de un producto se pide de a tramos (revisión del 28-11-2026, #118). */
describe('pedir el historial de un producto', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('pide el primer tramo, y el siguiente desde donde quedó', async () => {
    const urls: string[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return { ok: true, status: 200, text: async () => '[]' } as unknown as Response
      }),
    )

    await inventarioApi.movimientos('p1')
    await inventarioApi.movimientos('p1', { desde: 100, cuantos: 100 })

    expect(urls).toEqual([
      '/api/inventario/movimientos/p1?desde=0&cuantos=100',
      '/api/inventario/movimientos/p1?desde=100&cuantos=100',
    ])
  })
})
