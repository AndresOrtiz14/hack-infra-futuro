import { describe, expect, it } from 'vitest'
import type { Promocion } from '../../api/promociones'
import { rebajasDelCarrito } from '../../lib/promociones'
import { detalleDePromo, loQueFaltaParaLaPromo, ordenarPromos, rebajaPorPromo, type ProductoDeLaPromo } from './promos-de-la-caja'

const promo = (o: Partial<Promocion>): Promocion => ({
  id: 'p1',
  productoId: null,
  categoria: null,
  items: [],
  nombre: 'Promo',
  tipo: 'llevando',
  cantidad: null,
  precio: null,
  porcentaje: null,
  desde: null,
  hasta: null,
  activa: true,
  vigente: true,
  ...o,
})

const PRODUCTOS: ProductoDeLaPromo[] = [
  { id: 'marraqueta', nombre: 'Marraqueta', precio: 2190, categoria: 'Panadería' },
  { id: 'leche', nombre: 'Leche entera', precio: 1290, categoria: 'Lácteos' },
  { id: 'cerveza', nombre: 'Cerveza Cristal lata', precio: 1590, categoria: 'Cervezas' },
  { id: 'escudo', nombre: 'Cerveza Escudo lata', precio: 1490, categoria: 'cervezas ' },
]
const porId = new Map(PRODUCTOS.map((p) => [p.id, p]))

describe('el detalle de cada promo en la caja (17-11-2026)', () => {
  it('el combo dice qué lleva, cuánto sale suelto, cuánto con la promo y cuánto se ahorra', () => {
    const d = detalleDePromo(promo({ tipo: 'combo', nombre: 'Once', precio: 4990, items: [{ productoId: 'marraqueta', cantidad: 2 }, { productoId: 'leche', cantidad: 1 }], hasta: '2026-11-30' }), porId)
    expect(d).toMatchObject({ oferta: 'El combo sale $4.990', queLleva: '2 Marraqueta + 1 Leche entera', precioNormal: 2190 * 2 + 1290, precioConPromo: 4990, ahorro: 680, vigencia: 'hasta el 30-11-2026', sePuedeAgregar: true })
  })

  it('el combo con un producto que ya no está no se puede agregar', () => {
    const d = detalleDePromo(promo({ tipo: 'combo', precio: 3000, items: [{ productoId: 'marraqueta', cantidad: 1 }, { productoId: 'borrado', cantidad: 1 }] }), porId)
    expect(d.sePuedeAgregar).toBe(false)
    expect(d.lleva[1]).toMatchObject({ nombre: 'Un producto que ya no está', disponible: false })
  })

  it('llevando N de un producto: lo de N unidades sueltas contra el precio de la promo', () => {
    const d = detalleDePromo(promo({ tipo: 'llevando', productoId: 'cerveza', cantidad: 6, precio: 6000 }), porId)
    expect(d).toMatchObject({ oferta: 'Llevando 6, $6.000', queLleva: '6 Cerveza Cristal lata', precioNormal: 9540, precioConPromo: 6000, ahorro: 3540, vigencia: 'Siempre', sePuedeAgregar: true })
  })

  it('la de una categoría muestra los productos para elegir (sin importar mayúsculas ni espacios) y no se agrega con un toque', () => {
    const d = detalleDePromo(promo({ tipo: 'llevando', categoria: 'Cervezas', cantidad: 3, precio: 4000 }), porId, PRODUCTOS)
    expect(d).toMatchObject({ queLleva: 'Cualquiera de Cervezas', precioNormal: null, ahorro: null, sePuedeAgregar: false })
    expect(d.paraElegir.map((p) => p.id)).toEqual(['cerveza', 'escudo'])
  })

  it('el porcentaje dice el precio de una unidad con y sin la rebaja', () => {
    const d = detalleDePromo(promo({ tipo: 'porcentaje', productoId: 'leche', porcentaje: 20 }), porId)
    expect(d).toMatchObject({ oferta: '20% de descuento', queLleva: 'Leche entera', precioNormal: 1290, precioConPromo: 1032, ahorro: 258 })
  })
})

describe('lo que falta en la cuenta para completar la promo', () => {
  const combo = promo({ tipo: 'combo', items: [{ productoId: 'marraqueta', cantidad: 2 }, { productoId: 'leche', cantidad: 1 }] })

  it('con la cuenta vacía, el combo entero', () => {
    expect(loQueFaltaParaLaPromo(combo, [])).toEqual([
      { productoId: 'marraqueta', cantidad: 2 },
      { productoId: 'leche', cantidad: 1 },
    ])
  })

  it('con parte del combo ya pasada, solo lo que falta', () => {
    expect(loQueFaltaParaLaPromo(combo, [{ productoId: 'marraqueta', cantidad: 1 }])).toEqual([
      { productoId: 'marraqueta', cantidad: 1 },
      { productoId: 'leche', cantidad: 1 },
    ])
  })

  it('con un combo completo, otro entero; las unidades de más cuentan para el siguiente', () => {
    expect(loQueFaltaParaLaPromo(combo, [{ productoId: 'marraqueta', cantidad: 3 }, { productoId: 'leche', cantidad: 1 }])).toEqual([
      { productoId: 'marraqueta', cantidad: 1 },
      { productoId: 'leche', cantidad: 1 },
    ])
  })

  it('llevando 6: lo que falta para el próximo grupo de 6', () => {
    const seis = promo({ tipo: 'llevando', productoId: 'cerveza', cantidad: 6 })
    expect(loQueFaltaParaLaPromo(seis, [])).toEqual([{ productoId: 'cerveza', cantidad: 6 }])
    expect(loQueFaltaParaLaPromo(seis, [{ productoId: 'cerveza', cantidad: 4 }])).toEqual([{ productoId: 'cerveza', cantidad: 2 }])
    expect(loQueFaltaParaLaPromo(seis, [{ productoId: 'cerveza', cantidad: 6 }])).toEqual([{ productoId: 'cerveza', cantidad: 6 }])
  })

  it('porcentaje: una unidad; de una categoría: nada, se elige', () => {
    expect(loQueFaltaParaLaPromo(promo({ tipo: 'porcentaje', productoId: 'leche' }), [])).toEqual([{ productoId: 'leche', cantidad: 1 }])
    expect(loQueFaltaParaLaPromo(promo({ tipo: 'llevando', categoria: 'Cervezas', cantidad: 3 }), [])).toEqual([])
  })
})

describe('la lista de promos', () => {
  it('primero los combos, después las de cantidad y las de porcentaje, cada grupo por nombre', () => {
    const lista = ordenarPromos([promo({ nombre: 'B', tipo: 'porcentaje' }), promo({ nombre: 'Z', tipo: 'combo' }), promo({ nombre: 'A', tipo: 'llevando' }), promo({ nombre: 'C', tipo: 'combo' })])
    expect(lista.map((p) => p.nombre)).toEqual(['C', 'Z', 'A', 'B'])
  })

  it('lo que va rebajando cada promo en la cuenta se suma por su nombre', () => {
    const r = rebajaPorPromo([
      { lineaId: 'a', descuento: 300, nombre: 'Once' },
      { lineaId: 'b', descuento: 370, nombre: 'Once' },
      { lineaId: 'c', descuento: 500, nombre: '6 latas' },
    ])
    expect(Object.fromEntries(r)).toEqual({ Once: 670, '6 latas': 500 })
  })
})

/**
 * DOS SIX-PACKS EN LA CAJA INSTALADA (#28 de la lista del 29-11): la cuenta de
 * la caja usa la misma rebaja que Vender y que el servidor, así la venta que
 * se sube después cuadra con lo cobrado.
 */
describe('la promo de 12 con dos renglones de 6 en la caja', () => {
  const doce = promo({ tipo: 'llevando', productoId: 'cerveza', cantidad: 12, precio: 15_000, nombre: 'Llevando 12, $15.000' })
  const cuenta = [
    { id: 'r1', productoId: 'cerveza', cantidad: 6, precio: 1590, descuento: 0 },
    { id: 'r2', productoId: 'cerveza', cantidad: 6, precio: 1590, descuento: 0 },
  ]

  it('se aplica: 12 latas de $1.590 ($19.080) por $15.000, $4.080 de rebaja entre los dos renglones', () => {
    const rebajas = rebajasDelCarrito([doce], cuenta)

    expect(rebajas.map((r) => r.lineaId)).toEqual(['r1', 'r2'])
    expect(rebajaPorPromo(rebajas).get('Llevando 12, $15.000')).toBe(4080)
  })

  it('y lo que falta para la próxima es otro grupo entero de 12', () => {
    expect(loQueFaltaParaLaPromo(doce, cuenta)).toEqual([{ productoId: 'cerveza', cantidad: 12 }])
  })
})
