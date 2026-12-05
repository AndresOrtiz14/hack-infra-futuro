import { describe, expect, it } from 'vitest'
import { candidatosAReceta } from './candidatos-a-receta'

const producto = (id: string, nombre: string, sePrepara = false) => ({ id, nombre, sePrepara })

const CATALOGO = [
  producto('pan', 'Marraqueta'),
  producto('sandwich', 'Barros Luco', true),
  producto('torta', 'Torta de mil hojas'),
  producto('bebida', 'Bebida 1,5 L'),
  producto('masa', 'Masa base'),
]

describe('la lista de Recetas', () => {
  it('trae al pan con receta aunque ya tenga producción anotada', () => {
    // No se arma en el momento ni está para revisar: solo GET /recetas lo sabe.
    const lista = candidatosAReceta(CATALOGO, [{ productoId: 'pan' }], [])
    expect(lista.map((p) => p.id)).toContain('pan')
  })

  it('junta las tres fuentes sin repetir y deja afuera lo que no lleva receta', () => {
    const lista = candidatosAReceta(
      CATALOGO,
      [{ productoId: 'pan' }, { productoId: 'sandwich' }, { productoId: 'torta' }],
      [{ productoId: 'torta' }, { productoId: 'masa' }],
    )
    expect(lista.map((p) => p.id)).toEqual(['sandwich', 'pan', 'masa', 'torta'])
  })

  it('el que se arma en el momento entra aunque todavía no tenga receta escrita', () => {
    expect(candidatosAReceta(CATALOGO, [], []).map((p) => p.id)).toEqual(['sandwich'])
  })

  it('un id que el catálogo no trae no entra: no hay ficha que abrir', () => {
    const lista = candidatosAReceta(CATALOGO, [{ productoId: 'desactivado' }], [])
    expect(lista.map((p) => p.id)).toEqual(['sandwich'])
  })

  it('va por nombre, en español', () => {
    const lista = candidatosAReceta(
      [producto('b', 'Ñoquis'), producto('a', 'Empanada'), producto('c', 'ají')],
      [{ productoId: 'a' }, { productoId: 'b' }, { productoId: 'c' }],
      [],
    )
    expect(lista.map((p) => p.nombre)).toEqual(['ají', 'Empanada', 'Ñoquis'])
  })
})
