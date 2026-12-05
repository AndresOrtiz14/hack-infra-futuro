import { describe, expect, it } from 'vitest'
import type { LineaVentaResumen } from '../api/ventas'
import { garantiaDeLaVenta, vendidoSinGarantia } from './garantia-de-la-venta'

const renglon = (o: Partial<LineaVentaResumen>): LineaVentaResumen => ({
  id: 'l',
  productoId: 'bebida',
  descripcion: 'Bebida retornable',
  cantidad: 1,
  precioUnitario: 1000,
  precioUnitarioBruto: 1190,
  tasaIva: 19,
  subtotal: 1000,
  ...o,
})
const casco = (cantidad: number) =>
  renglon({ id: 'c', productoId: null, descripcion: 'Envase en garantía', cantidad, precioUnitario: 300, precioUnitarioBruto: 300, tasaIva: 0, subtotal: 300 * cantidad, garantiaEnvase: true })

/** Dos bebidas de $1.190 y dos cascos de $300: $2.980. */
const venta = (acreditado = 0) => ({ totales: { total: 2_980 }, acreditado, lineas: [renglon({ cantidad: 2 }), casco(2)] })

describe('la garantía del casco en el Resumen (#30 de la lista del 29-11)', () => {
  it('lo vendido son las dos bebidas; los $600 de los cascos no son venta', () => {
    expect(garantiaDeLaVenta(venta())).toBe(600)
    expect(vendidoSinGarantia(venta())).toBe(2_380)
  })

  it('si trajo un casco y se le devolvió con nota, lo vendido sigue siendo lo mismo', () => {
    expect(vendidoSinGarantia(venta(300))).toBe(2_380)
  })

  it('devuelta entera queda en cero, no en negativo', () => {
    expect(vendidoSinGarantia(venta(2_980))).toBe(0)
  })

  it('sin cascos, o con un servidor que no marca el casco, es lo de siempre', () => {
    expect(vendidoSinGarantia({ totales: { total: 2_380 }, lineas: [renglon({ cantidad: 2 })] })).toBe(2_380)
    expect(vendidoSinGarantia({ totales: { total: 2_980 } })).toBe(2_980)
  })
})
