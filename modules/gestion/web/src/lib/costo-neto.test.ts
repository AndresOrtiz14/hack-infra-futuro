import { describe, expect, it } from 'vitest'
import { costoParaGuardar, netoDesdeConIva } from './costo-neto'

describe('el costo se guarda neto', () => {
  it('lo escrito con IVA se pasa a neto', () => {
    expect(netoDesdeConIva(1190)).toBe(1000)
    expect(costoParaGuardar('1190', true)).toBe('1000')
  })

  it('lo escrito neto se guarda tal cual, y vacío sigue siendo sin costo', () => {
    expect(costoParaGuardar('1000', false)).toBe('1000')
    expect(costoParaGuardar('', true)).toBe('')
  })

  describe('con el impuesto a las bebidas', () => {
    // La factura: neto $1.000, IVA $190 y el ILA sobre el mismo neto. Por
    // unidad dice el total; lo que costó es el neto más el ILA.
    it('una cerveza (20,5 %) escrita como viene en la factura guarda neto + ILA, sin IVA', () => {
      expect(netoDesdeConIva(1395, '26')).toBe(1205)
      expect(costoParaGuardar('1395', true, '26')).toBe('1205')
    })

    it('un pisco (31,5 %) y una bebida (10 %) también', () => {
      expect(netoDesdeConIva(1505, '24')).toBe(1315)
      expect(netoDesdeConIva(1290, '27')).toBe(1100)
      expect(netoDesdeConIva(1370, '271')).toBe(1180)
    })

    it('sin ILA puesto se calcula igual que siempre', () => {
      expect(costoParaGuardar('1190', true, null)).toBe('1000')
    })

    it('escrito neto no se toca: el ILA solo cambia la cuenta de lo escrito con IVA', () => {
      expect(costoParaGuardar('1205', false, '26')).toBe('1205')
    })
  })
})
