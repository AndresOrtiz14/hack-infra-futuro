import { describe, expect, it } from 'vitest'
import { comisionParaGuardar } from './comision-de-servicio'
import { teclearCantidad, teclearPesos } from './numero-escrito'

/*
 * A5: la comisión de 2,5 % se guardaba como 25 %. El campo ya entregaba "2.5",
 * y la pantalla le sacaba el punto como si fuera de miles.
 */
describe('La comisión de una recarga se guarda como se escribió', () => {
  it('2,5 % escrito con coma se guarda 2,5, no 25', () => {
    const delCampo = teclearCantidad('2,5').valor
    expect(comisionParaGuardar('porcentaje', delCampo)).toBe(2.5)
  })

  it('corregir un servicio sin tocar el campo deja el porcentaje que tenía', () => {
    // El campo parte con el valor guardado, tal cual: String(2.5).
    expect(comisionParaGuardar('porcentaje', String(2.5))).toBe(2.5)
    expect(comisionParaGuardar('porcentaje', '5')).toBe(5)
  })

  it('los pesos por operación van enteros, con el punto de miles', () => {
    expect(comisionParaGuardar('fijo', teclearPesos('1.000').valor)).toBe(1000)
    expect(comisionParaGuardar('fijo', '150')).toBe(150)
  })

  it('un campo vacío no se guarda como cero', () => {
    expect(comisionParaGuardar('porcentaje', '')).toBeNull()
    expect(comisionParaGuardar('fijo', '')).toBeNull()
  })
})
