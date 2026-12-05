import { describe, expect, it } from 'vitest'
import { nombreSinCortes, nombreYFormato } from './nombre-de-producto'

const NBSP = '\u00A0'

describe('El nombre del producto en el azulejo', () => {
  it('el número y su unidad quedan pegados, para que la unidad no caiga sola en otra línea', () => {
    expect(nombreSinCortes('Galletas de vino 150 g')).toBe(`Galletas de vino 150${NBSP}g`)
    expect(nombreSinCortes('Detergente líquido 3 L')).toBe(`Detergente líquido 3${NBSP}L`)
    expect(nombreSinCortes('Papel higiénico 4 rollos')).toBe(`Papel higiénico 4${NBSP}rollos`)
  })

  it('con decimales, con coma o punto', () => {
    expect(nombreSinCortes('Bebida cola 1,5 L')).toBe(`Bebida cola 1,5${NBSP}L`)
    expect(nombreSinCortes('Agua mineral 1.6 L')).toBe(`Agua mineral 1.6${NBSP}L`)
  })

  it('no toca números que no van con una unidad', () => {
    expect(nombreSinCortes('Arroz grado 1 1 kg')).toBe(`Arroz grado 1 1${NBSP}kg`)
    expect(nombreSinCortes('Vienesas 20 un')).toBe(`Vienesas 20${NBSP}un`)
    expect(nombreSinCortes('Galletas 3 sabores')).toBe('Galletas 3 sabores')
  })

  it('no confunde el comienzo de una palabra con una unidad', () => {
    expect(nombreSinCortes('Pack 2 galletas')).toBe('Pack 2 galletas')
    expect(nombreSinCortes('Té 100 bolsitas')).toBe(`Té 100${NBSP}bolsitas`)
  })
})

describe('El formato del producto, aparte del nombre', () => {
  it('el formato del final se separa para que nunca quede cortado', () => {
    expect(nombreYFormato('Fideos spaghetti Carozzi N°5 400 g')).toEqual({ nombre: 'Fideos spaghetti Carozzi N°5', formato: `400${NBSP}g` })
    expect(nombreYFormato('Bebida cola 1,5 L')).toEqual({ nombre: 'Bebida cola', formato: `1,5${NBSP}L` })
    expect(nombreYFormato('Aceite maravilla 900ml')).toEqual({ nombre: 'Aceite maravilla', formato: `900${NBSP}ml` })
  })

  it('sin formato al final, el nombre queda entero', () => {
    expect(nombreYFormato('Yogur batido frutilla')).toEqual({ nombre: 'Yogur batido frutilla', formato: null })
    expect(nombreYFormato('Coca Cola 1,5 L retornable')).toEqual({ nombre: 'Coca Cola 1,5 L retornable', formato: null })
    expect(nombreYFormato('Galletas 3 sabores')).toEqual({ nombre: 'Galletas 3 sabores', formato: null })
  })

  it('un nombre que es solo el formato no se vacía', () => {
    expect(nombreYFormato('500 g')).toEqual({ nombre: '500 g', formato: null })
  })
})
