import { describe, expect, it } from 'vitest'
import {
  abreMasDatos,
  camposPlegadosConDatos,
  productoNuevoParaCrear,
} from './ficha-de-producto'

describe('Qué se pliega en la ficha del producto', () => {
  it('el producto del minimarket, sin nada de eso cargado, arranca plegado', () => {
    const coca = {
      marca: null,
      categoria: null,
      minimoDeVenta: null,
      ubicacion: null,
      escalonesDePrecio: [],
      presentacion: null,
      unidadAlternativa: null,
      codigosAlternativos: [],
    }
    expect(camposPlegadosConDatos(coca)).toEqual([])
    expect(abreMasDatos(coca)).toBe(false)
  })

  it('con la marca cargada abre solo: plegado no es escondido', () => {
    expect(abreMasDatos({ marca: 'Coca Cola' })).toBe(true)
    expect(camposPlegadosConDatos({ marca: 'Coca Cola' })).toEqual(['marca'])
  })

  it('la categoría también lo abre', () => {
    expect(camposPlegadosConDatos({ categoria: 'Bebidas' })).toEqual(['categoria'])
    expect(abreMasDatos({ categoria: 'Bebidas' })).toBe(true)
  })

  it('la ubicación en la bodega también lo abre', () => {
    expect(camposPlegadosConDatos({ ubicacion: 'Pasillo 3, rack B' })).toEqual(['ubicacion'])
  })

  it('un mínimo de venta de verdad lo abre; el cero es lo mismo que nada', () => {
    expect(abreMasDatos({ minimoDeVenta: 6 })).toBe(true)
    expect(abreMasDatos({ minimoDeVenta: 0 })).toBe(false)
  })

  it('el precio por cantidad, el bulto, la otra unidad y los otros códigos lo abren', () => {
    expect(abreMasDatos({ escalonesDePrecio: [{ desde: 12, precio: 900 }] })).toBe(true)
    expect(abreMasDatos({ presentacion: 'Saco de 25 kg' })).toBe(true)
    expect(abreMasDatos({ unidadAlternativa: 'unidad' })).toBe(true)
    expect(abreMasDatos({ codigosAlternativos: ['7801234567890'] })).toBe(true)
  })

  it('espacios en blanco no son un dato cargado', () => {
    expect(abreMasDatos({ marca: '   ', categoria: '', ubicacion: '  ' })).toBe(false)
  })

  it('lista todo lo que el mayorista sí tiene cargado', () => {
    expect(
      camposPlegadosConDatos({
        marca: 'Soprole',
        categoria: 'Lácteos',
        minimoDeVenta: 6,
        ubicacion: 'Cámara 1',
        escalonesDePrecio: [{ desde: 12, precio: 900 }],
      }),
    ).toEqual(['marca', 'categoria', 'minimoDeVenta', 'ubicacion', 'escalonesDePrecio'])
  })

  it('sin producto no abre nada: la ficha todavía no cargó', () => {
    expect(abreMasDatos(null)).toBe(false)
    expect(camposPlegadosConDatos(undefined)).toEqual([])
  })
})

describe('El producto nuevo nace con su unidad', () => {
  const base = {
    nombre: ' Jamón pierna ',
    precio: '12990',
    tasaIva: '19' as const,
    codigo: '',
    costo: '',
    categoria: '',
    unidad: 'kg',
  }

  it('el jamón se crea por kilo, así la caja acepta 0,350', () => {
    expect(productoNuevoParaCrear(base)).toEqual({
      nombre: 'Jamón pierna',
      precio: 12990,
      tasaIva: '19',
      codigo: undefined,
      costo: undefined,
      categoria: undefined,
      unidad: 'kg',
      esAlcohol: undefined,
    })
  })

  it('sin elegir nada nace por unidad, como siempre', () => {
    expect(productoNuevoParaCrear({ ...base, unidad: '' }).unidad).toBe('un')
  })

  // Revisión del front del 15-09: la botillería tenía el horario de alcohol
  // puesto y vendía igual a cualquier hora, porque no había dónde marcar qué
  // producto es alcohol.
  it('la botella nace marcada como alcohol, para que el horario la frene', () => {
    expect(productoNuevoParaCrear({ ...base, esAlcohol: true }).esAlcohol).toBe(true)
  })

  it('el pan no manda nada: el producto nace sin alcohol', () => {
    expect(productoNuevoParaCrear(base).esAlcohol).toBeUndefined()
  })
})
