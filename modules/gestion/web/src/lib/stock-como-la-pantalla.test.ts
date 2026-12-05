import { describe, expect, it } from 'vitest'
import type { Producto } from '../api/productos'
import type { Stock } from '../api/inventario'
import { filasComoLaPantalla } from './stock-como-la-pantalla'

const producto = (id: string, nombre: string, extra: Partial<Producto> = {}): Producto => ({
  id,
  nombre,
  codigo: null,
  precio: 1000,
  costo: null,
  tasaIva: '19',
  unidad: 'un',
  stockMinimo: 0,
  activo: true,
  ...extra,
})
const ficha = (productoId: string, cantidad: number, stockMinimo = 0): Stock => ({
  productoId,
  cantidad,
  stockMinimo,
  bajoMinimo: stockMinimo > 0 && cantidad <= stockMinimo,
})

describe('Lo que se baja a Excel desde Stock es lo que se está mirando, entero', () => {
  const productos = [
    producto('z', 'Zapallo'),
    producto('a', 'Arroz'),
    producto('b', 'Bebida'),
    producto('c', 'Azúcar', { codigo: '7801234500012', categoria: 'Abarrotes' }),
  ]
  const fichas = [ficha('z', 10), ficha('a', 3, 5), ficha('b', -2), ficha('c', 0), ficha('huerfana', 4)]

  it('primero el faltante, después lo que hay que reponer, el resto por nombre; sin fichas huérfanas', () => {
    expect(filasComoLaPantalla(productos, fichas, { vista: 'todas', buscar: '' }).map((f) => f.producto.nombre)).toEqual([
      'Bebida',
      'Arroz',
      'Azúcar',
      'Zapallo',
    ])
  })

  it('las pestañas de reponer y de faltante', () => {
    expect(filasComoLaPantalla(productos, fichas, { vista: 'bajo', buscar: '' }).map((f) => f.producto.nombre)).toEqual([
      'Arroz',
    ])
    expect(filasComoLaPantalla(productos, fichas, { vista: 'negativo', buscar: '' }).map((f) => f.producto.nombre)).toEqual([
      'Bebida',
    ])
  })

  it('busca sin tildes y por código, pero no por la categoría', () => {
    expect(filasComoLaPantalla(productos, fichas, { vista: 'todas', buscar: 'azucar' }).map((f) => f.producto.nombre)).toEqual([
      'Azúcar',
    ])
    expect(filasComoLaPantalla(productos, fichas, { vista: 'todas', buscar: '345' }).map((f) => f.producto.nombre)).toEqual([
      'Azúcar',
    ])
    expect(filasComoLaPantalla(productos, fichas, { vista: 'todas', buscar: 'abarrotes' })).toEqual([])
  })

  it('con el orden y los filtros de las columnas', () => {
    const orden = { columna: 'stock', sentido: 'baja' as const }
    expect(filasComoLaPantalla(productos, fichas, { vista: 'todas', buscar: '', orden })[0].producto.nombre).toBe('Zapallo')
    expect(
      filasComoLaPantalla(productos, fichas, { vista: 'todas', buscar: '', rangos: { stock: { desde: 1, hasta: 5 } } }).map(
        (f) => f.producto.nombre,
      ),
    ).toEqual(['Arroz'])
  })
})
