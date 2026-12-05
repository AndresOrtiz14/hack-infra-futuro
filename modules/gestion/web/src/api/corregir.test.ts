import { afterEach, describe, expect, it, vi } from 'vitest'
import { gastosApi } from './gastos'
import { promocionesApi } from './promociones'

/**
 * Revisión del front del 15-09: una categoría de gasto mal escrita quedaba
 * para siempre y una promo mal cargada solo se apagaba.
 */
describe('corregir lo que se cargó mal', () => {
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
        return { ok: true, status: 204, text: async () => '' } as unknown as Response
      }),
    )
    return llamadas
  }

  it('la categoría de gasto se renombra', async () => {
    const llamadas = servidor()

    await gastosApi.renombrarCategoria('c1', 'Electricidad')

    expect(llamadas).toEqual([
      { url: '/api/categorias-gasto/c1', metodo: 'PATCH', cuerpo: { nombre: 'Electricidad' } },
    ])
  })

  it('la promo mal cargada se borra', async () => {
    const llamadas = servidor()

    await promocionesApi.borrar('p1')

    expect(llamadas).toEqual([{ url: '/api/promociones/p1', metodo: 'DELETE', cuerpo: undefined }])
  })
})
