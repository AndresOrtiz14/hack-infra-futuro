import { describe, expect, it } from 'vitest'
import { escribirRangos, leerOrden, leerRangos, ordenarYFiltrar, parametrosDeLaTabla } from './orden-y-filtros'

describe('los rangos en la dirección', () => {
  it('van y vuelven igual', () => {
    const texto = 'precio:1000:2000,margen::15'
    expect(leerRangos(texto)).toEqual({ precio: { desde: 1000, hasta: 2000 }, margen: { desde: null, hasta: 15 } })
    expect(escribirRangos(leerRangos(texto))).toBe(texto)
  })

  it('lo que no se entiende no filtra', () => {
    expect(leerRangos(null)).toEqual({})
    expect(leerRangos('precio::,costo:abc:,1:2:3')).toEqual({})
  })
})

describe('el orden en la dirección', () => {
  it('solo de las columnas que la tabla ordena', () => {
    expect(leerOrden(new URLSearchParams('orden=precio&sentido=baja'), ['precio'])).toEqual({ columna: 'precio', sentido: 'baja' })
    expect(leerOrden(new URLSearchParams('orden=clave'), ['precio'])).toBeNull()
    expect(leerOrden(new URLSearchParams(''), ['precio'])).toBeNull()
  })
})

it('sin orden ni filtros no se le agrega nada al pedido', () => {
  expect(parametrosDeLaTabla({ orden: null, rangos: {} })).toEqual({})
  expect(parametrosDeLaTabla({ orden: { columna: 'stock', sentido: 'sube' }, rangos: leerRangos('stock:0:5') })).toEqual({
    orden: 'stock',
    sentido: 'sube',
    rangos: 'stock:0:5',
  })
})

describe('ordenarYFiltrar', () => {
  const filas = [
    { nombre: 'Pan', costo: 1300 },
    { nombre: 'Agua', costo: null },
    { nombre: 'Ñoquis', costo: 900 },
    { nombre: 'Oro', costo: 900 },
  ]
  const nombres = (orden: Parameters<typeof ordenarYFiltrar>[1]['orden'], rangos = {}) =>
    ordenarYFiltrar(filas, { orden, rangos }, (f, c) => f[c as 'nombre' | 'costo']).map((f) => f.nombre)

  it('lo que no tiene el dato va al final en los dos sentidos', () => {
    expect(nombres({ columna: 'costo', sentido: 'sube' })).toEqual(['Ñoquis', 'Oro', 'Pan', 'Agua'])
    expect(nombres({ columna: 'costo', sentido: 'baja' })).toEqual(['Pan', 'Ñoquis', 'Oro', 'Agua'])
  })

  it('el texto va en orden del español y sin orden queda como venía', () => {
    expect(nombres({ columna: 'nombre', sentido: 'sube' })).toEqual(['Agua', 'Ñoquis', 'Oro', 'Pan'])
    expect(nombres(null)).toEqual(['Pan', 'Agua', 'Ñoquis', 'Oro'])
  })

  it('el rango deja afuera lo que no tiene el dato', () => {
    expect(nombres(null, leerRangos('costo::1000'))).toEqual(['Ñoquis', 'Oro'])
  })
})
