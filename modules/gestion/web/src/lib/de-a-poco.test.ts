import { describe, expect, it } from 'vitest'
import { cuantosHay, cuantosMostrar, deAPoco, textoDeVerMas, verMas, DE_A_CUANTOS } from './de-a-poco'

const lista = (n: number) => Array.from({ length: n }, (_, i) => i)
const productos = { singular: 'producto', plural: 'productos' }

describe('Las listas largas se muestran de a poco', () => {
  it('de 2.149 productos se dibujan los primeros 50, y dice cuántos faltan', () => {
    const tramo = deAPoco(lista(2149), DE_A_CUANTOS)
    expect(tramo.visibles).toHaveLength(50)
    expect(tramo.visibles[0]).toBe(0)
    expect(tramo.total).toBe(2149)
    expect(tramo.quedan).toBe(2099)
    expect(tramo.siguiente).toBe(50)
  })

  it('una lista corta se ve entera y no ofrece ver más', () => {
    const tramo = deAPoco(lista(16), DE_A_CUANTOS)
    expect(tramo.visibles).toHaveLength(16)
    expect(tramo.quedan).toBe(0)
    expect(tramo.siguiente).toBe(0)
  })

  it('al final, ver más trae solo las que quedan', () => {
    const tramo = deAPoco(lista(120), 100)
    expect(tramo.visibles).toHaveLength(100)
    expect(tramo.quedan).toBe(20)
    expect(tramo.siguiente).toBe(20)
  })

  it('un número raro nunca deja la tabla vacía', () => {
    expect(deAPoco(lista(80), 0).visibles).toHaveLength(50)
    expect(deAPoco(lista(80), Number.NaN).visibles).toHaveLength(50)
  })

  it('con la misma búsqueda se queda donde iba, aunque la lista se recargue', () => {
    const avance = verMas({ clave: 'todos|', mostrando: 50 }, 'todos|')
    expect(avance).toEqual({ clave: 'todos|', mostrando: 100 })
    expect(cuantosMostrar(avance, 'todos|')).toBe(100)
  })

  it('al cambiar la búsqueda o la pestaña vuelve a las primeras 50', () => {
    const avance = { clave: 'todos|', mostrando: 300 }
    expect(cuantosMostrar(avance, 'todos|pisco')).toBe(50)
    expect(cuantosMostrar(avance, 'bajo|')).toBe(50)
    // Y ver más sobre la búsqueda nueva parte de 50, no de 300.
    expect(verMas(avance, 'bajo|')).toEqual({ clave: 'bajo|', mostrando: 100 })
  })

  it('cuenta los productos con punto de miles, y cuántos calzan al buscar', () => {
    expect(cuantosHay(2149, 2149, productos)).toBe('2.149 productos')
    expect(cuantosHay(16, 2149, productos)).toBe('16 de 2.149 productos')
    expect(cuantosHay(1, 1, productos)).toBe('1 producto')
    expect(cuantosHay(0, 2149, productos)).toBe('0 de 2.149 productos')
  })

  it('el botón del final dice cuántos aparecen y cuántos faltan, sin guiones', () => {
    expect(textoDeVerMas({ quedan: 2099, siguiente: 50 })).toBe('Ver 50 más · quedan 2.099')
    expect(textoDeVerMas({ quedan: 20, siguiente: 20 })).toBe('Ver los 20 que quedan')
    expect(textoDeVerMas({ quedan: 1, siguiente: 1 })).toBe('Ver el último que queda')
  })
})
