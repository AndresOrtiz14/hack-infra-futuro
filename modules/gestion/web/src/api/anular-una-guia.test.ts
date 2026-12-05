import { afterEach, describe, expect, it, vi } from 'vitest'
import { despachoApi } from './despacho'

/**
 * #58 (revisión del 28-11-2026): anular una guía ya despachada devuelve al
 * stock todo lo que salió en el camión, y lo hacía cualquiera. Ahora el
 * servidor pide la clave de un administrador, y la pantalla la manda.
 */
describe('anular una guía lleva la clave del administrador', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('la clave viaja en el cuerpo del pedido', async () => {
    const pedidos: Array<{ url: string; metodo?: string; cuerpo: unknown }> = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        pedidos.push({ url, metodo: init?.method, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined })
        return { ok: true, status: 204, text: async () => '' } as unknown as Response
      }),
    )

    await despachoApi.anular('guia-1', 'clave-del-dueno')

    expect(pedidos).toHaveLength(1)
    expect(pedidos[0].url).toContain('/remitos/guia-1/anular')
    expect(pedidos[0].metodo).toBe('POST')
    expect(pedidos[0].cuerpo).toEqual({ clave: 'clave-del-dueno' })
  })
})
