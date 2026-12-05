import { describe, expect, it } from 'vitest'
import type { ItemPedido } from '../api/pedidos'
import type { Promocion } from '../api/promociones'
import {
  aCobrarEnLaPuerta,
  cobroEnLaPuerta,
  devolucionesParaMarcar,
  hayDevoluciones,
  renglonesDevolvibles,
} from './devolucion-en-la-puerta'

/** Revisión del front del 15-09: "Reparto siempre boletea todo". */
describe('lo que el cliente no se quedó', () => {
  const items: ItemPedido[] = [
    { id: 'i1', productoId: 'p1', descripcion: 'Pan marraqueta', cantidad: 20, precioUnitario: 1500 },
    { id: 'i2', productoId: 'p2', descripcion: 'Leche', cantidad: 6, precioUnitario: 1200 },
    { id: 'i3', productoId: null, descripcion: 'Flete', cantidad: 1, precioUnitario: 3000 },
  ]

  it('se queda con 15 de 20: viajan las 5 que volvieron', () => {
    expect(devolucionesParaMarcar(items, { i1: '5' })).toEqual([{ productoId: 'p1', cantidad: 5 }])
  })

  it('lo que no está en el catálogo no se puede devolver al stock, así que no viaja ni descuenta', () => {
    expect(devolucionesParaMarcar(items, { i3: '1' })).toEqual([])
    expect(aCobrarEnLaPuerta(items, { i3: '1' })).toBe(40200)
  })

  it('no vuelve más de lo que se llevó', () => {
    expect(devolucionesParaMarcar(items, { i2: '99' })).toEqual([{ productoId: 'p2', cantidad: 6 }])
  })

  it('en la puerta se cobra el pedido menos lo que volvió', () => {
    // 20 x 1.500 + 6 x 1.200 + 3.000 = 40.200, menos 5 panes = 32.700.
    expect(aCobrarEnLaPuerta(items, {})).toBe(40200)
    expect(aCobrarEnLaPuerta(items, { i1: '5' })).toBe(32700)
  })

  it('devolver todo el pedido deja solo lo que no se puede devolver', () => {
    expect(aCobrarEnLaPuerta(items, { i1: '20', i2: '6', i3: '1' })).toBe(3000)
  })

  // Si el mismo producto está en dos renglones, el servidor le resta la
  // devolución a CADA renglón: devolver 3 de dos renglones de 6 facturaría 6
  // en vez de 9. Hasta que la API distinga el renglón, no se ofrece.
  it('el producto que está en dos renglones no se ofrece para devolver', () => {
    const repetido: ItemPedido[] = [
      ...items,
      { id: 'i4', productoId: 'p2', descripcion: 'Leche', cantidad: 6, precioUnitario: 1200 },
    ]
    expect(renglonesDevolvibles(repetido).map((i) => i.id)).toEqual(['i1'])
    expect(devolucionesParaMarcar(repetido, { i2: '3' })).toEqual([])
    expect(aCobrarEnLaPuerta(repetido, { i2: '3' })).toBe(47400)
    expect(hayDevoluciones(repetido, { i2: '3' })).toBe(false)
  })

  it('lo escrito vacío, en cero o con letras no es una devolución', () => {
    expect(hayDevoluciones(items, { i1: '', i2: '0', i3: 'dos' })).toBe(false)
    expect(hayDevoluciones(items, { i1: '2,5' })).toBe(true)
  })
})

/**
 * "PONER $X" CON LA PROMO DE LA BOLETA (revisión del 28-11). La boleta del
 * reparto sale con las promociones, pero el botón sugería el total sin ellas:
 * el repartidor cobraba de más y el cobro se rechazaba al cerrar la ruta.
 */
describe('lo que se cobra en la puerta, con la promo', () => {
  const promo = (cambios: Partial<Promocion>): Promocion => ({
    id: 'pr',
    productoId: 'p1',
    categoria: null,
    items: [],
    nombre: 'Pan 10%',
    tipo: 'porcentaje',
    cantidad: null,
    precio: null,
    porcentaje: 10,
    desde: null,
    hasta: null,
    activa: true,
    vigente: true,
    ...cambios,
  })
  const items: ItemPedido[] = [
    { id: 'i1', productoId: 'p1', descripcion: 'Pan marraqueta', cantidad: 10, precioUnitario: 1000 },
    { id: 'i2', productoId: 'p2', descripcion: 'Leche', cantidad: 2, precioUnitario: 1200 },
  ]

  it('sugiere el total con la promo, que es lo que dice la boleta', () => {
    expect(aCobrarEnLaPuerta(items, {}, [promo({})])).toBe(11400)
    expect(cobroEnLaPuerta(items, {}, [promo({})]).rebaja).toBe(1000)
  })

  it('la promo va sobre lo que se quedó, no sobre lo que salió', () => {
    // Devolvió 2 panes: 8 a $1.000 con 10% = $7.200, más la leche.
    expect(aCobrarEnLaPuerta(items, { i1: '2' }, [promo({})])).toBe(9600)
  })

  it('"llevando 3": si con lo que volvió ya no completa el grupo, no hay rebaja', () => {
    const tresPorDosMil = promo({ tipo: 'llevando', cantidad: 3, precio: 2000, porcentaje: null })
    const pan: ItemPedido[] = [{ id: 'i1', productoId: 'p1', descripcion: 'Pan', cantidad: 3, precioUnitario: 1000 }]
    expect(aCobrarEnLaPuerta(pan, {}, [tresPorDosMil])).toBe(2000)
    expect(aCobrarEnLaPuerta(pan, { i1: '1' }, [tresPorDosMil])).toBe(2000)
  })

  it('una promo que no corre hoy no rebaja', () => {
    expect(aCobrarEnLaPuerta(items, {}, [promo({ vigente: false })])).toBe(12400)
  })

  it('la de una categoría entera, con la categoría de cada producto', () => {
    const latas = promo({ productoId: null, categoria: 'Panes', tipo: 'llevando', cantidad: 5, precio: 4000, porcentaje: null })
    expect(aCobrarEnLaPuerta(items, {}, [latas], (id) => (id === 'p1' ? 'Panes' : 'Lácteos'))).toBe(10400)
  })
})
