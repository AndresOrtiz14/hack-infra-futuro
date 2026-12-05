import { describe, expect, it } from 'vitest'
import { HUECO, numerosDePagina, paginaDeLaDireccion, rangoDeLaPagina } from './paginas'
import { parametrosDePagina } from '../api/productos'

const productos = { singular: 'producto', plural: 'productos' }

describe('Las páginas de una lista que pide el servidor', () => {
  it('con pocas páginas se muestran todas', () => {
    expect(numerosDePagina(1, 1)).toEqual([1])
    expect(numerosDePagina(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('sin páginas (lista vacía) igual hay una', () => {
    expect(numerosDePagina(1, 0)).toEqual([1])
  })

  it('en el medio: la primera, la última, la actual y una a cada lado', () => {
    expect(numerosDePagina(20, 43)).toEqual([1, HUECO, 19, 20, 21, HUECO, 43])
  })

  it('cerca de las puntas, cinco seguidas para que la fila no salte', () => {
    expect(numerosDePagina(1, 43)).toEqual([1, 2, 3, 4, 5, HUECO, 43])
    expect(numerosDePagina(4, 43)).toEqual([1, 2, 3, 4, 5, HUECO, 43])
    expect(numerosDePagina(43, 43)).toEqual([1, HUECO, 39, 40, 41, 42, 43])
  })

  it('con más de siete páginas la fila tiene siempre siete lugares, para que los botones no se corran', () => {
    for (const paginas of [8, 9, 43, 400]) {
      for (let actual = 1; actual <= paginas; actual++) {
        const fila = numerosDePagina(actual, paginas)
        expect(fila).toHaveLength(7)
        expect(fila).toContain(actual)
        expect(fila[0]).toBe(1)
        expect(fila[6]).toBe(paginas)
      }
    }
  })

  it('una página fuera de rango se lee como la punta más cercana', () => {
    expect(numerosDePagina(99, 43)).toEqual(numerosDePagina(43, 43))
  })

  it('dice cuáles se están viendo', () => {
    expect(rangoDeLaPagina(2, 50, 2149, productos)).toBe('51 a 100 de 2.149 productos')
    expect(rangoDeLaPagina(43, 50, 2149, productos)).toBe('2.101 a 2.149 de 2.149 productos')
    expect(rangoDeLaPagina(1, 50, 16, productos)).toBe('16 productos')
    expect(rangoDeLaPagina(1, 50, 1, productos)).toBe('1 producto')
  })

  it('buscando, dice también de cuántos: en una página, como la lista de a 50', () => {
    expect(rangoDeLaPagina(1, 50, 12, productos, 2149)).toBe('12 de 2.149 productos')
    expect(rangoDeLaPagina(2, 50, 312, productos, 2149)).toBe('51 a 100 de 312 productos · 2.149 en total')
  })

  it('la página de la dirección: lo que no es un entero positivo es la primera', () => {
    expect(paginaDeLaDireccion('3')).toBe(3)
    expect(paginaDeLaDireccion(null)).toBe(1)
    expect(paginaDeLaDireccion('0')).toBe(1)
    expect(paginaDeLaDireccion('-2')).toBe(1)
    expect(paginaDeLaDireccion('2.5')).toBe(1)
    expect(paginaDeLaDireccion('abc')).toBe(1)
  })

  it('lo que se le pide al servidor no lleva los filtros vacíos', () => {
    expect(parametrosDePagina({ pagina: 1, estado: 'activos', buscar: '  ', categoria: '' })).toBe(
      'pagina=1&estado=activos',
    )
    expect(parametrosDePagina({ pagina: 2, estado: 'inactivos', buscar: 'fideos 400', categoria: 'Lácteos' })).toBe(
      'pagina=2&estado=inactivos&buscar=fideos+400&categoria=L%C3%A1cteos',
    )
    const tabla = { orden: { columna: 'precio', sentido: 'baja' as const }, rangos: { precio: { desde: 1000, hasta: null } } }
    expect(Object.fromEntries(new URLSearchParams(parametrosDePagina({ pagina: 1, estado: 'activos', porPagina: 12, ...tabla })))).toEqual({
      pagina: '1',
      porPagina: '12',
      estado: 'activos',
      orden: 'precio',
      sentido: 'baja',
      rangos: 'precio:1000:',
    })
  })
})
