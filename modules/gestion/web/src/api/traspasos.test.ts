import { afterEach, describe, expect, it, vi } from 'vitest'
import { traspasosApi } from './traspasos'

/**
 * Re-auditoría del 19-10: anular un traspaso que ya salió pide la clave de un
 * administrador. La pantalla la pide y tiene que llegar al servidor.
 */
describe('anular un traspaso', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const cuerpos: Array<unknown> = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        cuerpos.push(init?.body === undefined ? undefined : JSON.parse(String(init.body)))
        return { ok: true, status: 201, text: async () => '{"resultado":"aplicado"}' } as unknown as Response
      }),
    )
    return cuerpos
  }

  it('con la clave del administrador, la manda', async () => {
    const cuerpos = servidor()
    await traspasosApi.anular('t-1', 'clave-del-jefe')
    expect(cuerpos[0]).toEqual({ claveAdmin: 'clave-del-jefe' })
  })

  it('el borrador se anula sin clave, como siempre', async () => {
    const cuerpos = servidor()
    await traspasosApi.anular('t-1')
    expect(cuerpos[0]).toBeUndefined()
  })
})
