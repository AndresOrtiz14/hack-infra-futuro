import { afterEach, describe, expect, it, vi } from 'vitest'
import { claveParaReintentar, cobrosPendientes, cobrosVisibles, GRACIA_EN_VUELO_MS, type CobroPendiente } from './cobros-pendientes'

const cobro = (ventaId: string): CobroPendiente => ({
  ventaId,
  clienteId: '',
  monto: 1000,
  medioPago: 'efectivo',
  fecha: '2026-09-22T12:00:00.000Z',
  detalle: 'Boleta de $1.000',
})

describe('cobrosVisibles', () => {
  it('no muestra el cobro que esta pestaña acaba de anotar y sigue en vuelo', () => {
    const r = cobrosVisibles([cobro('a')], new Map([['a', 1_000]]), 1_300)
    expect(r.visibles).toEqual([])
    expect(r.revisarEnMs).toBe(GRACIA_EN_VUELO_MS - 300)
  })

  it('lo muestra si pasó la gracia sin resolverse (falló o quedó colgado)', () => {
    const r = cobrosVisibles([cobro('a')], new Map([['a', 1_000]]), 1_000 + GRACIA_EN_VUELO_MS)
    expect(r.visibles.map((c) => c.ventaId)).toEqual(['a'])
    expect(r.revisarEnMs).toBeNull()
  })

  it('muestra de inmediato los que no están en vuelo en esta pestaña', () => {
    const r = cobrosVisibles([cobro('viejo'), cobro('nuevo')], new Map([['nuevo', 5_000]]), 6_000)
    expect(r.visibles.map((c) => c.ventaId)).toEqual(['viejo'])
    expect(r.revisarEnMs).toBe(GRACIA_EN_VUELO_MS - 1_000)
  })
})

describe('el reintento desde Caja', () => {
  it('USA LA CLAVE DEL COBRO ORIGINAL: si sí había entrado, el servidor devuelve el mismo y no mete la plata dos veces', () => {
    expect(claveParaReintentar({ claveIdempotencia: 'pos-1:cobro' }, () => 'nueva')).toBe('pos-1:cobro')
  })

  it('una anotación vieja, sin clave, se reintenta con una nueva como antes', () => {
    expect(claveParaReintentar({}, () => 'nueva')).toBe('nueva')
  })
})

describe('el pago con dos medios deja un pendiente por parte', () => {
  afterEach(() => vi.unstubAllGlobals())

  function conAlmacen() {
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => guardado.set(k, v),
      removeItem: (k: string) => guardado.delete(k),
    })
    return () => [...guardado.values()].flatMap((v) => JSON.parse(v) as CobroPendiente[])
  }

  it('la parte dos no pisa a la uno, y cada una se resuelve por su cuenta', () => {
    const pendientes = conAlmacen()
    cobrosPendientes.anotar({ ...cobro('v1'), parte: 1, medioPago: 'efectivo' })
    cobrosPendientes.anotar({ ...cobro('v1'), parte: 2, medioPago: 'debito' })
    expect(pendientes().map((c) => c.parte)).toEqual([1, 2])

    cobrosPendientes.resolver('v1', 1)
    expect(pendientes().map((c) => c.parte)).toEqual([2])
    cobrosPendientes.resolver('v1')
    expect(pendientes()).toEqual([])
  })

  it('sin partes, la misma venta sigue reemplazando a su pendiente anterior', () => {
    const pendientes = conAlmacen()
    cobrosPendientes.anotar({ ...cobro('v1'), monto: 1000 })
    cobrosPendientes.anotar({ ...cobro('v1'), monto: 2000 })
    expect(pendientes().map((c) => c.monto)).toEqual([2000])
  })
})
