import { describe, expect, it } from 'vitest'
import { cuantoQueda, estadoDelStock, filasDelStock, guardarAnotado, leerAnotado, leerCantidad, textoDelAnotado, unidadesDelBulto } from './stock'

describe('leerCantidad', () => {
  it('lee enteros y decimales con coma o punto', () => {
    expect(leerCantidad('24', true)).toBe(24)
    expect(leerCantidad(' 1,5 ', false)).toBe(1.5)
    expect(leerCantidad('0.755', false)).toBe(0.755)
  })

  it('por unidad no acepta decimales', () => {
    expect(leerCantidad('1,5', true)).toBeNull()
  })

  it('lo que no es un número no sirve', () => {
    expect(leerCantidad('', true)).toBeNull()
    expect(leerCantidad('-3', true)).toBeNull()
    expect(leerCantidad('2x', true)).toBeNull()
    expect(leerCantidad('1,2,3', false)).toBeNull()
  })
})

describe('cuantoQueda', () => {
  it('suma lo que llegó, en bultos si corresponde', () => {
    expect(cuantoQueda(12, 24, 1)).toBe(36)
    expect(cuantoQueda(12, 2, 24)).toBe(60)
    expect(cuantoQueda(0.5, 1.25, 1)).toBe(1.75)
  })

  it('sin saber lo que hay, no inventa', () => {
    expect(cuantoQueda(null, 3, 1)).toBeNull()
    expect(cuantoQueda(3, null, 1)).toBeNull()
  })
})

describe('unidadesDelBulto', () => {
  it('solo cuando el bulto trae más de una', () => {
    expect(unidadesDelBulto({ presentacion: 'Caja de 24', unidadesPorBulto: 24 })).toBe(24)
    expect(unidadesDelBulto({ presentacion: 'Unidad', unidadesPorBulto: 1 })).toBeNull()
    expect(unidadesDelBulto({ presentacion: null, unidadesPorBulto: 24 })).toBeNull()
    expect(unidadesDelBulto({})).toBeNull()
  })
})

describe('textoDelAnotado', () => {
  it('dice qué se hizo', () => {
    expect(textoDelAnotado({ que: 'llego', cantidad: 24, unidad: 'un' })).toBe('+24')
    expect(textoDelAnotado({ que: 'corregido', cantidad: 10, unidad: 'un' })).toBe('Quedan 10')
    expect(textoDelAnotado({ que: 'nuevo', cantidad: 1.5, unidad: 'kg' })).toBe('Nuevo · 1,5 kg')
  })
})

describe('lo anotado hoy', () => {
  it('se guarda por negocio y día, y lo roto se lee como vacío', () => {
    const mapa = new Map<string, string>()
    const guardado = { getItem: (k: string) => mapa.get(k) ?? null, setItem: (k: string, v: string) => void mapa.set(k, v) }
    const a = { id: '1', nombre: 'Coca 1,5', que: 'llego' as const, cantidad: 6, unidad: 'un', queda: 18, cuando: '2026-10-31T12:00:00Z' }
    guardarAnotado('neg', '2026-10-31', [a], guardado)
    expect(leerAnotado('neg', '2026-10-31', guardado)).toEqual([a])
    expect(leerAnotado('neg', '2026-11-01', guardado)).toEqual([])
    mapa.set('gestio.caja.stock-anotado:neg:2026-10-31', '{roto')
    expect(leerAnotado('neg', '2026-10-31', guardado)).toEqual([])
  })
})

describe('la lista al entrar a Stock (15-11-2026)', () => {
  it('sin stock, por acabarse (la regla del servidor: igual o menor al mínimo, con mínimo), con stock o sin dato', () => {
    expect(estadoDelStock({ cantidad: 0, stockMinimo: 6 })).toBe('sin_stock')
    expect(estadoDelStock({ cantidad: -2, stockMinimo: 0 })).toBe('sin_stock')
    expect(estadoDelStock({ cantidad: 5, stockMinimo: 5 })).toBe('por_acabarse')
    expect(estadoDelStock({ cantidad: 2, stockMinimo: 5 })).toBe('por_acabarse')
    expect(estadoDelStock({ cantidad: 6, stockMinimo: 5 })).toBe('con_stock')
    expect(estadoDelStock({ cantidad: 3, stockMinimo: 0 })).toBe('con_stock')
    expect(estadoDelStock(null)).toBe('sin_dato')
    expect(estadoDelStock({ cantidad: 0, stockMinimo: 0 }, true)).toBe('sin_dato')
  })

  const p = (id: string, nombre: string, sePrepara = false) => ({ id, nombre, sePrepara })
  const productos = [p('a', 'Azúcar'), p('b', 'Aceite'), p('c', 'Huevos'), p('d', 'Leche'), p('e', 'Completo', true), p('f', 'Bebida')]
  const fichas = new Map([
    ['a', { cantidad: 22, stockMinimo: 5 }],
    ['b', { cantidad: 0, stockMinimo: 6 }],
    ['c', { cantidad: 2, stockMinimo: 5 }],
    ['d', { cantidad: 8, stockMinimo: 10 }],
    ['f', { cantidad: 40, stockMinimo: 0 }],
  ])

  it('sin buscar: lo que se acabó, lo que se acaba, el resto por nombre y al final lo que no tiene número', () => {
    const { filas, cuenta } = filasDelStock(productos, fichas, { buscados: null, filtro: 'todos' })
    expect(filas.map((f) => f.producto.nombre)).toEqual(['Aceite', 'Huevos', 'Leche', 'Azúcar', 'Bebida', 'Completo'])
    expect(cuenta).toEqual({ todos: 6, por_acabarse: 2, sin_stock: 1 })
  })

  it('los filtros muestran solo lo suyo', () => {
    expect(filasDelStock(productos, fichas, { buscados: null, filtro: 'por_acabarse' }).filas.map((f) => f.producto.id)).toEqual(['c', 'd'])
    expect(filasDelStock(productos, fichas, { buscados: null, filtro: 'sin_stock' }).filas.map((f) => f.producto.id)).toEqual(['b'])
  })

  it('buscando: el orden del buscador, y la cuenta de cada filtro es sobre lo buscado', () => {
    const buscados = [productos[3], productos[0]]
    const { filas, cuenta } = filasDelStock(productos, fichas, { buscados, filtro: 'todos' })
    expect(filas.map((f) => f.producto.nombre)).toEqual(['Leche', 'Azúcar'])
    expect(cuenta).toEqual({ todos: 2, por_acabarse: 1, sin_stock: 0 })
  })
})
