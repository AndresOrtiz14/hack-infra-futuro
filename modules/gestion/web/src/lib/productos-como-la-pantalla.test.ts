import { describe, expect, it } from 'vitest'
import type { Producto } from '../api/productos'
import { productosComoLaPantalla } from './productos-como-la-pantalla'

const producto = (nombre: string, extra: Partial<Producto> = {}): Producto => ({
  id: nombre,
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

describe('Lo que se baja a Excel es lo que se está mirando, entero', () => {
  const catalogo = [
    producto('Yogur', { categoria: 'lacteos' }),
    producto('Leche entera', { categoria: 'Lácteos', codigo: '7801234500012' }),
    producto('Azúcar vieja', { activo: false }),
    producto('Pan amasado', { categoria: 'Panadería' }),
  ]

  it('sin filtros: los activos, en orden alfabético', () => {
    expect(productosComoLaPantalla(catalogo, { vista: 'activos', categoria: '', buscar: '' }).map((p) => p.nombre)).toEqual([
      'Leche entera',
      'Pan amasado',
      'Yogur',
    ])
  })

  it('la pestaña de inactivos trae solo los desactivados', () => {
    expect(productosComoLaPantalla(catalogo, { vista: 'inactivos', categoria: '', buscar: '' }).map((p) => p.nombre)).toEqual([
      'Azúcar vieja',
    ])
  })

  it('la categoría escrita de cualquier forma, y la búsqueda sin tildes y por código', () => {
    expect(
      productosComoLaPantalla(catalogo, { vista: 'activos', categoria: 'LACTEOS', buscar: '' }).map((p) => p.nombre),
    ).toEqual(['Leche entera', 'Yogur'])
    expect(productosComoLaPantalla(catalogo, { vista: 'activos', categoria: '', buscar: '450001' }).map((p) => p.nombre)).toEqual([
      'Leche entera',
    ])
    expect(productosComoLaPantalla(catalogo, { vista: 'activos', categoria: '', buscar: 'panaderia' }).map((p) => p.nombre)).toEqual([
      'Pan amasado',
    ])
  })

  it('con el orden y los filtros de las columnas', () => {
    const precios = [producto('Té', { precio: 900 }), producto('Vino', { precio: 5490 }), producto('Pan', { precio: 1500 })]
    const conLaTabla = { vista: 'activos' as const, categoria: '', buscar: '', orden: { columna: 'precio', sentido: 'baja' as const } }
    expect(productosComoLaPantalla(precios, conLaTabla).map((p) => p.nombre)).toEqual(['Vino', 'Pan', 'Té'])
    expect(
      productosComoLaPantalla(precios, { ...conLaTabla, rangos: { precio: { desde: 1000, hasta: 2000 } } }).map((p) => p.nombre),
    ).toEqual(['Pan'])
  })
})
