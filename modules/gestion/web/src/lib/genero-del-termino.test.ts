import { describe, expect, it } from 'vitest'
import { TERMINOS_POR_DEFECTO, type Termino } from './terminologia'
import { del, este, nuevo, segunGenero, un } from './genero-del-termino'

const t = (singular: string): Termino => ({
  singular,
  plural: `${singular}s`,
  min: singular.charAt(0).toLowerCase() + singular.slice(1),
  pluralMin: `${singular.toLowerCase()}s`,
})

describe('Las palabras del rubro con su género', () => {
  it('la guía de despacho es "nueva" y "esta", no "nuevo" ni "este"', () => {
    expect(nuevo(TERMINOS_POR_DEFECTO.remito)).toBe('Nueva guía de despacho')
    expect(este(TERMINOS_POR_DEFECTO.remito)).toBe('Esta guía de despacho')
  })

  it('el reparto de la bodega es "este", no "esta"', () => {
    expect(este(t('Reparto'))).toBe('Este reparto')
    expect(nuevo(t('Reparto'))).toBe('Nuevo reparto')
  })

  it('cliente y producto siguen como siempre', () => {
    expect(nuevo(TERMINOS_POR_DEFECTO.cliente)).toBe('Nuevo cliente')
    expect(del(TERMINOS_POR_DEFECTO.cliente)).toBe('del cliente')
    expect(un(TERMINOS_POR_DEFECTO.producto)).toBe('un producto')
  })

  it('guía, venta, porción y unidad son femeninas', () => {
    expect(nuevo(t('Guía'))).toBe('Nueva guía')
    expect(del(t('Guía'))).toBe('de la guía')
    expect(un(t('Venta'))).toBe('una venta')
    expect(un(t('Porción'))).toBe('una porción')
    expect(un(t('Unidad'))).toBe('una unidad')
  })
})

describe('Lo que concuerda con la palabra', () => {
  it('"guías de despacho emitidas" y "repartos emitidos"', () => {
    expect(segunGenero(TERMINOS_POR_DEFECTO.remito, 'emitidos', 'emitidas')).toBe('emitidas')
    expect(segunGenero(t('Reparto'), 'emitidos', 'emitidas')).toBe('emitidos')
  })
})
