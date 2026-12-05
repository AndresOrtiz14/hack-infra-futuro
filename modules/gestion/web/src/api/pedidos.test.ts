import { afterEach, describe, expect, it, vi } from 'vitest'
import { pedidosApi } from './pedidos'

/**
 * Revisión del front del 15-09: un pedido que retira el cliente quedaba para
 * siempre "en camino", y la lista de repartidores llegaba vacía a cualquiera
 * que no fuera el dueño.
 */
describe('pedidosApi', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const llamadas: { url: string; metodo: string; cuerpo: unknown }[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        llamadas.push({
          url,
          metodo: init?.method ?? 'GET',
          cuerpo: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
        })
        return { ok: true, status: 200, text: async () => '[]' } as unknown as Response
      }),
    )
    return llamadas
  }

  it('lo retira el cliente: se entrega sin documento', async () => {
    const llamadas = servidor()

    await pedidosApi.entregar('p1')

    expect(llamadas).toEqual([{ url: '/api/pedidos/p1/entregar', metodo: 'PATCH', cuerpo: {} }])
  })

  it('con la venta que lo respalda, el documento viaja igual que antes', async () => {
    const llamadas = servidor()

    await pedidosApi.entregar('p1', 'v9')

    expect(llamadas[0].cuerpo).toEqual({ documentoId: 'v9' })
  })

  it('la lista de quién lo lleva no es la de usuarios del dueño', async () => {
    const llamadas = servidor()

    await pedidosApi.repartidores()

    expect(llamadas).toEqual([{ url: '/api/pedidos/repartidores', metodo: 'GET', cuerpo: undefined }])
  })
})
