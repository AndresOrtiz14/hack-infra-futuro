import { afterEach, describe, expect, it, vi } from 'vitest'
import { inventarioApi } from './inventario'

/** La merma dice por qué salió (revisión del 28-11-2026, #113). */
describe('anotar una merma', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const cuerpos: unknown[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        cuerpos.push(JSON.parse(String(init?.body)))
        return { ok: true, status: 200, text: async () => JSON.stringify({ resultado: 'registrado' }) } as unknown as Response
      }),
    )
    return cuerpos
  }

  it('va con su motivo, con o sin el módulo de merma', async () => {
    const cuerpos = servidor()

    await inventarioApi.merma('p1', 3, 'clave-1', 'roto')
    await inventarioApi.salida('p1', 2, 'ajuste_manual', 'clave-2', 'vencido')

    expect(cuerpos).toEqual([
      { cantidad: 3, motivo: 'merma', claveIdempotencia: 'clave-1', causa: 'roto' },
      { cantidad: 2, motivo: 'ajuste_manual', claveIdempotencia: 'clave-2', causa: 'vencido' },
    ])
  })
})
