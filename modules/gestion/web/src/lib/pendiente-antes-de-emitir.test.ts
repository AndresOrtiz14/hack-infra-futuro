import { afterEach, describe, expect, it, vi } from 'vitest'
import { cobrosPendientes, type CobroPendiente } from './cobros-pendientes'
import { pendientesAntesDeEmitir } from './pendiente-antes-de-emitir'

function conAlmacen() {
  const guardado = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => guardado.set(k, v),
    removeItem: (k: string) => guardado.delete(k),
  })
  return () => [...guardado.values()].flatMap((v) => JSON.parse(v) as CobroPendiente[])
}

const venta = (cobros: Array<{ medioPago: string; monto: number }>) => ({
  ventaId: 'v1',
  clienteId: 'consumidor-final',
  clave: 'pos-1',
  detalle: 'Boleta de $3.290',
  fecha: '2026-11-28T12:41:00.000Z',
  cobros,
})

/**
 * LA RESPUESTA PERDIDA AL EMITIR NO DEJA UNA VENTA HUÉRFANA.
 *
 * El caso real: la boleta sale, la respuesta no llega, el cliente agrega un pan
 * y el cajero cobra una cuenta nueva. La primera quedaba emitida sin cobro y
 * sin ningún aviso, porque el pendiente se anotaba recién cuando la emisión
 * contestaba.
 */
describe('el pendiente se anota antes de emitir', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('SI LA EMISIÓN NO CONTESTA, LA VENTA YA ESTÁ EN COBROS PENDIENTES, con la clave del cobro', () => {
    const pendientes = conAlmacen()
    pendientesAntesDeEmitir(venta([{ medioPago: 'efectivo', monto: 3290 }])).forEach((p) => cobrosPendientes.anotar(p))
    // ...y acá la emisión se cortó: nadie más anota nada.
    expect(pendientes()).toEqual([
      {
        ventaId: 'v1',
        clienteId: 'consumidor-final',
        fecha: '2026-11-28T12:41:00.000Z',
        monto: 3290,
        medioPago: 'efectivo',
        detalle: 'Boleta de $3.290',
        claveIdempotencia: 'pos-1:cobro',
      },
    ])
  })

  it('el cobro de después reemplaza la misma anotación y la borra al entrar: no quedan dos', () => {
    const pendientes = conAlmacen()
    pendientesAntesDeEmitir(venta([{ medioPago: 'efectivo', monto: 3290 }])).forEach((p) => cobrosPendientes.anotar(p))
    // Lo que anota el cobro del mostrador después de emitir (POS.tsx).
    cobrosPendientes.anotar({ ...pendientes()[0], fecha: '2026-11-28T12:41:02.000Z' })
    expect(pendientes()).toHaveLength(1)
    cobrosPendientes.resolver('v1')
    expect(pendientes()).toEqual([])
  })

  it('con dos medios, una anotación por parte con la clave de cada parte', () => {
    const pendientes = conAlmacen()
    const cobros = [
      { medioPago: 'efectivo', monto: 2000 },
      { medioPago: 'debito', monto: 1290 },
    ]
    pendientesAntesDeEmitir(venta(cobros)).forEach((p) => cobrosPendientes.anotar(p))
    expect(pendientes().map((c) => [c.parte, c.claveIdempotencia, c.monto])).toEqual([
      [1, 'pos-1:cobro:1', 2000],
      [2, 'pos-1:cobro:2', 1290],
    ])
    // La parte uno entra, la dos no: queda solo la dos.
    cobrosPendientes.resolver('v1', 1)
    expect(pendientes().map((c) => c.parte)).toEqual([2])
  })

  it('si el servidor rechaza la emisión, la venta no salió y el aviso se borra', () => {
    const pendientes = conAlmacen()
    pendientesAntesDeEmitir(venta([{ medioPago: 'efectivo', monto: 3290 }])).forEach((p) => cobrosPendientes.anotar(p))
    cobrosPendientes.resolver('v1')
    expect(pendientes()).toEqual([])
  })
})
