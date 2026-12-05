import { describe, expect, it } from 'vitest'
import {
  buscadorDelSelector,
  elQueEligeElEnter,
  loQueSeVeAlElegir,
  ordenadosPorNombre,
  textoDelCampo,
} from './selector-de-producto'

const CATALOGO = [
  { id: 'q', nombre: 'Queso Niño', codigo: '2000300' },
  { id: 'a', nombre: 'Azúcar Iansa 1 kg', codigo: '7802000000011' },
  { id: 'f', nombre: 'Fideos spaghetti 400 g', codigo: '7802575000123' },
  { id: 'j', nombre: 'Jamón pierna', codigo: '2000100' },
]

const nombres = (lista: Array<{ nombre: string }>) => lista.map((p) => p.nombre)
const ver = (consulta: string, todos: Array<{ id: string; nombre: string; codigo?: string }> = CATALOGO, tope?: number) => {
  const ordenados = ordenadosPorNombre(todos)
  return loQueSeVeAlElegir({ buscador: buscadorDelSelector(todos), ordenados, consulta, tope })
}

describe('Elegir un producto con buscador', () => {
  it('sin escribir nada, muestra los primeros en orden alfabético', () => {
    expect(nombres(ver('').opciones)).toEqual([
      'Azúcar Iansa 1 kg',
      'Fideos spaghetti 400 g',
      'Jamón pierna',
      'Queso Niño',
    ])
  })

  it('el orden alfabético no lo mandan las tildes ni las mayúsculas', () => {
    const lista = [{ id: '1', nombre: 'zapallo' }, { id: '2', nombre: 'Ácido' }, { id: '3', nombre: 'Bebida' }]
    expect(nombres(ordenadosPorNombre(lista))).toEqual(['Ácido', 'Bebida', 'zapallo'])
  })

  it('busca sin tildes y con las palabras en cualquier orden, como en Vender', () => {
    expect(nombres(ver('azucar').opciones)).toEqual(['Azúcar Iansa 1 kg'])
    expect(nombres(ver('nino queso').opciones)).toEqual(['Queso Niño'])
    expect(nombres(ver('400 fideos').opciones)).toEqual(['Fideos spaghetti 400 g'])
  })

  it('el código del lector encuentra el producto', () => {
    expect(nombres(ver('7802575000123').opciones)).toEqual(['Fideos spaghetti 400 g'])
  })

  it('dice cuántos quedaron fuera en vez de dejarlos invisibles', () => {
    const muchos = Array.from({ length: 827 }, (_, i) => ({ id: String(i), nombre: `Producto ${i}` }))
    expect(ver('', muchos, 8).opciones).toHaveLength(8)
    expect(ver('', muchos, 8).aviso).toBe('y 819 más, sigue escribiendo')
  })

  it('avisa cuando no calza ninguno, sin dejar la lista muda', () => {
    const nada = ver('chocolate')
    expect(nada.opciones).toEqual([])
    expect(nada.sinResultados).toBe(true)
  })

  it('el Enter elige el primero de lo buscado, y nada si no se escribió', () => {
    expect(elQueEligeElEnter({ consulta: 'azucar', opciones: ver('azucar').opciones })?.nombre).toBe(
      'Azúcar Iansa 1 kg',
    )
    expect(elQueEligeElEnter({ consulta: '7802575000123', opciones: ver('7802575000123').opciones })?.nombre).toBe(
      'Fideos spaghetti 400 g',
    )
    // Sin escribir nada la lista es el abecedario, no una búsqueda: elegir el
    // primero guardaría un producto que nadie eligió.
    expect(elQueEligeElEnter({ consulta: '', opciones: ver('').opciones })).toBeNull()
    expect(elQueEligeElEnter({ consulta: '   ', opciones: ver('').opciones })).toBeNull()
    expect(elQueEligeElEnter({ consulta: 'chocolate', opciones: ver('chocolate').opciones })).toBeNull()
  })

  it('el campo dice lo escrito mientras se escribe y el nombre elegido cuando no', () => {
    expect(textoDelCampo({ consulta: 'azu', escribiendo: true, elegido: null })).toBe('azu')
    expect(
      textoDelCampo({ consulta: 'azu', escribiendo: false, elegido: { nombre: 'Azúcar Iansa 1 kg' } }),
    ).toBe('Azúcar Iansa 1 kg')
    expect(textoDelCampo({ consulta: '', escribiendo: false, elegido: null })).toBe('')
  })
})
