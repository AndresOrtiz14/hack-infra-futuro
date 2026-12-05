import { afterEach, describe, expect, it, vi } from 'vitest'
import { rutasApi } from './rutas'

/**
 * LO DEVUELTO VA A MERMA (29-11-2026): el servidor lo aceptaba desde antes, pero
 * la pantalla nunca lo mandaba y el pan de ayer volvía al stock como fresco.
 */
describe('rutasApi.cerrar', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const cuerpos: unknown[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        cuerpos.push(init?.body === undefined ? undefined : JSON.parse(String(init.body)))
        return { ok: true, status: 200, text: async () => '{"total":0}' } as unknown as Response
      }),
    )
    return cuerpos
  }

  it('con la casilla marcada, lo devuelto va a merma', async () => {
    const cuerpos = servidor()

    await rutasApi.cerrar('r1', undefined, true)

    expect(cuerpos).toEqual([{ devolucionAMerma: true }])
  })

  it('sin marcarla, se cierra como siempre: lo devuelto vuelve al estante', async () => {
    const cuerpos = servidor()

    await rutasApi.cerrar('r1')

    expect(cuerpos).toEqual([{}])
  })
})
