import { afterEach, describe, expect, it, vi } from 'vitest'
import { inventarioApi } from './inventario'

/**
 * EL CONTEO MANDA LA HORA DEL APARATO (revisión del 28-11-2026, #112): con ella
 * el servidor pasa las horas del conteo a su reloj, y el PC atrasado no
 * descuenta dos veces lo vendido justo antes de contar.
 */
describe('mandar el conteo', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('va con la hora que marca el aparato al mandar', async () => {
    const cuerpos: unknown[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        cuerpos.push(JSON.parse(String(init?.body)))
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ lineas: [], corregidos: 0, coinciden: 0 }),
        } as unknown as Response
      }),
    )

    await inventarioApi.contar(
      '2026-11-29T08:50:00.000Z',
      'toma-1',
      [{ productoId: 'coca', contado: 10, momento: '2026-11-29T08:50:00.000Z' }],
      () => new Date('2026-11-29T09:20:00.000Z'),
    )

    expect(cuerpos).toEqual([
      {
        momento: '2026-11-29T08:50:00.000Z',
        claveIdempotencia: 'toma-1',
        lineas: [{ productoId: 'coca', contado: 10, momento: '2026-11-29T08:50:00.000Z' }],
        relojDelAparato: '2026-11-29T09:20:00.000Z',
      },
    ])
  })
})
