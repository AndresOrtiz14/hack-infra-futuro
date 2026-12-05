import { describe, expect, it } from 'vitest'
import { categoriasDe, mismaCategoria, productosDeCategoria } from './categorias'

const catalogo = [
  { nombre: 'Whisky Johnnie Walker Rojo 750 ml', categoria: 'Whisky' },
  { nombre: 'Cerveza Cristal Lata 350 ml', categoria: 'Cervezas' },
  { nombre: 'Austral Calafate 500 ml', categoria: 'Cervezas' },
  { nombre: 'Hielo 1 kg', categoria: null },
  { nombre: 'Vaso', categoria: '' },
  { nombre: 'Bon o Bon', categoria: ' Confites ' },
]

describe('categoriasDe', () => {
  it('saca las categorías distintas, sin vacíos y en orden alfabético', () => {
    expect(categoriasDe(catalogo)).toEqual(['Cervezas', 'Confites', 'Whisky'])
  })

  it('un catálogo sin categorías no arma ningún estante', () => {
    expect(categoriasDe([{ nombre: 'Hielo', categoria: null }, { nombre: 'Vaso' }])).toEqual([])
  })
})

describe('la misma categoría escrita distinto es un solo estante', () => {
  // Revisión del front del 15-09: "lacteos" y "Lácteos" eran dos botones en
  // Vender y la góndola quedaba partida en dos.
  const mezclado = [
    { nombre: 'Leche', categoria: 'lacteos' },
    { nombre: 'Yogur', categoria: 'Lácteos' },
    { nombre: 'Quesillo', categoria: 'LACTEOS ' },
  ]

  it('un solo botón, con la versión mejor escrita', () => {
    expect(categoriasDe(mezclado)).toEqual(['Lácteos'])
  })

  it('dos formas de escribirla son la misma categoría', () => {
    expect(mismaCategoria('lacteos', 'Lácteos')).toBe(true)
    expect(mismaCategoria(' Confites ', 'confites')).toBe(true)
    expect(mismaCategoria('Cervezas', 'Vinos')).toBe(false)
  })

  it('el estante trae todos, se haya escrito como se haya escrito', () => {
    expect(productosDeCategoria(mezclado, 'lacteos').map((p) => p.nombre)).toEqual([
      'Leche',
      'Quesillo',
      'Yogur',
    ])
  })
})

describe('productosDeCategoria', () => {
  it('trae solo los del estante, ordenados como se leen', () => {
    expect(productosDeCategoria(catalogo, 'Cervezas').map((p) => p.nombre)).toEqual([
      'Austral Calafate 500 ml',
      'Cerveza Cristal Lata 350 ml',
    ])
  })

  it('no le importan los espacios de más con que se cargó la categoría', () => {
    expect(productosDeCategoria(catalogo, 'Confites').map((p) => p.nombre)).toEqual(['Bon o Bon'])
  })

  it('un estante que no existe está vacío, no rompe', () => {
    expect(productosDeCategoria(catalogo, 'Vinos')).toEqual([])
  })
})
