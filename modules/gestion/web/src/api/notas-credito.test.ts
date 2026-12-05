import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * SI LO DEVUELTO VUELVE AL ESTANTE (29-11-2026): desmarcado, la nota le dice al
 * servidor que lo devuelto va a merma. Marcado, se emite como siempre.
 */
describe('notasCreditoApi.emitir', () => {
  let enviados: Array<{ url: string; cuerpo: unknown }> = []

  beforeEach(() => {
    enviados = []
    const almacen = new Map<string, string>([['gestio.accessToken', 'token-de-prueba']])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        enviados.push({ url, cuerpo: init.body === undefined ? undefined : JSON.parse(String(init.body)) })
        return { ok: true, status: 200, text: async () => '{"correlativo":1}' } as unknown as Response
      }),
    )
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('si no vuelve al estante, lo dice', async () => {
    const { notasCreditoApi } = await import('./notas-credito')

    await notasCreditoApi.emitir('nc-1', null, { vuelveAlEstante: false })

    expect(enviados).toEqual([{ url: '/api/notas-credito/nc-1/emitir', cuerpo: { vuelveAlEstante: false } }])
  })

  it('si vuelve al estante, se emite como siempre, sin cuerpo', async () => {
    const { notasCreditoApi } = await import('./notas-credito')

    await notasCreditoApi.emitir('nc-1', null, { vuelveAlEstante: true })

    expect(enviados[0].cuerpo).toBeUndefined()
  })
})
