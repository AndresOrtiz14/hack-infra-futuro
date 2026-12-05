import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cobroDeLaNota, seCobraAlEmitir } from './notas-debito'

/**
 * LA NOTA DE DÉBITO DESDE "TODOS LOS LOCALES", COMO LA DE CRÉDITO: se hace y se
 * emite en el local elegido. Antes iba con el local guardado ("consolidado") y
 * el servidor la rechazaba con SIN_SUCURSAL_ACTIVA.
 */
describe('el local de la nota de débito', () => {
  let enviados: Array<{ url: string; headers: Record<string, string> }> = []

  beforeEach(() => {
    enviados = []
    const almacen = new Map<string, string>([
      ['gestio.accessToken', 'token-de-prueba'],
      ['gestio.sucursal', 'consolidado'],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        enviados.push({ url, headers: init.headers as Record<string, string> })
        return { ok: true, status: 200, text: async () => '{"id":"nd-1"}' } as unknown as Response
      }),
    )
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('crear y emitir con un local van a ese local', async () => {
    const { notasDebitoApi } = await import('./notas-debito')
    await notasDebitoApi.crear({ comprobanteId: 'v', CodigoReferenciaSii: 'corrige_montos', motivo: 'Flete', fecha: 'x' }, 'local-norte')
    await notasDebitoApi.emitir('nd-1', 'local-norte')
    expect(enviados.map((e) => e.headers['X-Sucursal'])).toEqual(['local-norte', 'local-norte'])
  })

  it('sin local, va el de donde se está mirando, como antes', async () => {
    const { notasDebitoApi } = await import('./notas-debito')
    await notasDebitoApi.emitir('nd-1')
    expect(enviados[0].headers['X-Sucursal']).toBe('consolidado')
  })

  it('el cobro de la nota va al local de la nota', async () => {
    const { notasDebitoApi } = await import('./notas-debito')
    await notasDebitoApi.cobrar(cobroDeLaNota({ notaId: 'nd-1', clienteId: 'c', total: 1190, medioPago: 'efectivo' }), 'local-norte')
    expect(enviados[0].url).toMatch(/\/cobros$/)
    expect(enviados[0].headers['X-Sucursal']).toBe('local-norte')
  })
})

/**
 * LA NOTA DE DÉBITO SOBRE UNA VENTA AL CONTADO SE COBRA AL EMITIRLA (24-10-2026).
 * Salía sin anotar nada: el SII recibía el IVA y la plata no entraba.
 */
describe('el cobro de la nota de débito', () => {
  it('se cobra al emitirla si la venta fue al contado; la fiada se suma a la deuda', () => {
    expect(seCobraAlEmitir({ formaPago: 'contado' })).toBe(true)
    expect(seCobraAlEmitir({ formaPago: 'sin_costo' })).toBe(true)
    expect(seCobraAlEmitir({ formaPago: 'credito' })).toBe(false)
  })

  it('sin saber cómo se pagó la venta no se cobra: queda en la libreta, a la vista', () => {
    expect(seCobraAlEmitir({})).toBe(false)
    expect(seCobraAlEmitir(null)).toBe(false)
  })

  it('se cobra contra la nota misma, con una clave por nota para no cobrar dos veces', () => {
    const cobro = cobroDeLaNota({
      notaId: 'nd-1',
      clienteId: 'cli-1',
      total: 1190,
      medioPago: 'debito',
      ahora: new Date('2026-10-24T15:00:00.000Z'),
    })
    expect(cobro).toEqual({
      claveIdempotencia: 'nd:nd-1:cobro',
      clienteId: 'cli-1',
      fecha: '2026-10-24T15:00:00.000Z',
      medioPago: 'debito',
      imputaciones: [{ ventaId: 'nd-1', monto: 1190, saldoPendiente: 1190 }],
    })
  })
})
