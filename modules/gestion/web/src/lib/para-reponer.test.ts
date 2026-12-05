import { describe, expect, it } from 'vitest'
import { lecturaParaReponer } from './para-reponer'

describe('Para reponer, en el Resumen', () => {
  it('LO QUE SE VENDE POR KILO VA CON COMA Y CON "kg": "faltan 0.75" se leía como setecientos cincuenta', () => {
    expect(lecturaParaReponer({ cantidad: -0.75, stockMinimo: 2 }, 'kg')).toEqual({
      detalle: 'vendiste más de lo anotado · mínimo 2 kg',
      aviso: 'faltan 0,75 kg',
    })
  })

  it('el mínimo y lo que queda también', () => {
    expect(lecturaParaReponer({ cantidad: 1.5, stockMinimo: 2.5 }, 'kg')).toEqual({
      detalle: 'mínimo 2,5 kg',
      aviso: 'quedan 1,5 kg',
    })
  })

  it('lo que va por unidad no lleva unidad al lado', () => {
    expect(lecturaParaReponer({ cantidad: 0, stockMinimo: 6 }, 'un')).toEqual({ detalle: 'mínimo 6', aviso: 'sin stock' })
  })
})
