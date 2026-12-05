import { describe, expect, it } from 'vitest'
import {
  cambiosDelDia,
  categoriasDeLaPlanilla,
  costosNetos,
  filtrarPlanilla,
  leerPorcentaje,
  preciosConPorcentaje,
} from './precio-del-dia'

const tomate = { productoId: 't', unidad: 'kg', categoria: 'Verduras', precio: 1000, costo: 600 }
const lechuga = { productoId: 'l', unidad: 'un', categoria: 'Verduras', precio: 800, costo: null }
const bebida = { productoId: 'b', unidad: 'un', categoria: 'Bebidas', precio: 1500, costo: 900 }

describe('lo que se guarda en Precio del día', () => {
  it('el precio y el costo van por separado, y solo lo que cambia', () => {
    expect(
      cambiosDelDia([tomate, lechuga, bebida], { t: '1200', b: '1500' }, { t: '700', l: '450', b: '' }),
    ).toEqual([
      { productoId: 't', precio: 1200, costo: 700 },
      // La lechuga solo cambió el costo, y la bebida no cambió nada.
      { productoId: 'l', costo: 450 },
    ])
  })

  it('lo que se tocó y se dejó vacío no se guarda como cero', () => {
    expect(cambiosDelDia([tomate], { t: '' }, { t: '' })).toEqual([])
  })
})

describe('lo que se mira en Precio del día', () => {
  it('solo lo que se vende por kilo', () => {
    expect(filtrarPlanilla([tomate, lechuga, bebida], { soloPorKilo: true, categoria: '' })).toEqual([tomate])
  })

  it('por estante', () => {
    expect(filtrarPlanilla([tomate, lechuga, bebida], { soloPorKilo: false, categoria: 'Bebidas' })).toEqual([bebida])
    expect(categoriasDeLaPlanilla([tomate, lechuga, bebida])).toEqual(['Bebidas', 'Verduras'])
  })

  it('con un backend que no manda la categoría, no hay estantes que ofrecer', () => {
    expect(categoriasDeLaPlanilla([{ ...tomate, categoria: undefined }])).toEqual([])
  })
})

describe('el costo de hoy se guarda neto', () => {
  it('escrito con IVA, como viene en la factura, se guarda sin IVA', () => {
    expect(costosNetos({ pan: '1190', queso: '' }, true)).toEqual({ pan: '1000', queso: '' })
  })

  it('escrito neto queda como está', () => {
    const costos = { pan: '1190' }
    expect(costosNetos(costos, false)).toBe(costos)
  })

  it('lo que se guarda es el neto', () => {
    const filas = [{ productoId: 'pan', unidad: 'un', precio: 2000, costo: 800 }]
    expect(cambiosDelDia(filas, {}, costosNetos({ pan: '1190' }, true))).toEqual([{ productoId: 'pan', costo: 1000 }])
  })
})

describe('subir o bajar un porcentaje a todo un estante', () => {
  const cervezas = [
    { productoId: 'c1', nombre: 'Cerveza lata', unidad: 'un', categoria: 'Cervezas', precio: 1234, costo: null },
    { productoId: 'c2', nombre: 'Cerveza botella', unidad: 'un', categoria: 'Cervezas', precio: 2000, costo: null },
    { productoId: 'p', nombre: 'Pan', unidad: 'kg', categoria: 'Panadería', precio: 2000, costo: null },
  ]

  it('sube el 8% solo a ese estante y redondea a $10 al más cercano', () => {
    expect(preciosConPorcentaje(cervezas, { categoria: 'Cervezas', porcentaje: 8, redondeo: 10 })).toEqual([
      { productoId: 'c2', nombre: 'Cerveza botella', antes: 2000, queda: 2160 },
      // 1.234 por 1,08 = 1.332,7, que a $10 es 1.330.
      { productoId: 'c1', nombre: 'Cerveza lata', antes: 1234, queda: 1330 },
    ])
  })

  it('a $50 y bajando: 2.000 menos el 7% = 1.860, que a $50 es 1.850', () => {
    const quedan = preciosConPorcentaje(cervezas, { categoria: 'Cervezas', porcentaje: -7, redondeo: 50 })
    expect(quedan.find((p) => p.productoId === 'c2')?.queda).toBe(1850)
  })

  it('no manda los que quedan igual, ni deja un precio en cero', () => {
    const redondo = [{ productoId: 'x', nombre: 'Chicle', unidad: 'un', categoria: 'Dulces', precio: 100, costo: null }]
    expect(preciosConPorcentaje(redondo, { categoria: 'Dulces', porcentaje: 1, redondeo: 50 })).toEqual([])
    expect(preciosConPorcentaje(redondo, { categoria: 'Dulces', porcentaje: -90, redondeo: 50 })[0].queda).toBe(50)
  })

  it('un porcentaje fuera de rango o sin estante no cambia nada', () => {
    expect(preciosConPorcentaje(cervezas, { categoria: 'Cervezas', porcentaje: 500, redondeo: 10 })).toEqual([])
    expect(preciosConPorcentaje(cervezas, { categoria: '', porcentaje: 8, redondeo: 10 })).toEqual([])
    expect(leerPorcentaje('8,5')).toBe(8.5)
    expect(leerPorcentaje('-5%')).toBe(-5)
    expect(leerPorcentaje('abc')).toBeNull()
  })
})
