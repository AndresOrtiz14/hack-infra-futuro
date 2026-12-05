import { describe, expect, it } from 'vitest'
import { plural, TERMINOS_POR_DEFECTO } from './terminologia'

describe('el plural de las palabras del negocio', () => {
  it('vocal suma s y consonante suma es', () => {
    expect(plural('Producto')).toBe('Productos')
    expect(plural('Unidad')).toBe('Unidades')
  })

  it('LAS TERMINADAS EN -ÓN O -IÓN PIERDEN LA TILDE: Cajones, no Cajónes', () => {
    expect(plural('Cajón')).toBe('Cajones')
    expect(plural('Porción')).toBe('Porciones')
    expect(plural('cajón')).toBe('cajones')
  })

  it('y lo mismo las otras agudas en n o en s', () => {
    expect(plural('Almacén')).toBe('Almacenes')
    expect(plural('Inglés')).toBe('Ingleses')
  })

  it('en los compuestos el plural va en el sustantivo principal', () => {
    expect(plural('Guía de despacho')).toBe('Guías de despacho')
    expect(plural('Porción de torta')).toBe('Porciones de torta')
  })

  it('los términos por defecto salen como siempre', () => {
    expect(TERMINOS_POR_DEFECTO.remito.plural).toBe('Guías de despacho')
    expect(TERMINOS_POR_DEFECTO.unidad.pluralMin).toBe('unidades')
  })
})
