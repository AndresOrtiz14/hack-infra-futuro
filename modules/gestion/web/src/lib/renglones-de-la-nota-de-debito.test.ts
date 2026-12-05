import { describe, expect, it } from 'vitest'
import {
  lineasDeLaNotaDeDebito,
  renglonesQueCobran,
  totalDeLosRenglones,
  type RenglonDeNotaDeDebito,
} from './renglones-de-la-nota-de-debito'

const renglon = (monto: string, descripcion = 'Flete no cobrado'): RenglonDeNotaDeDebito => ({
  descripcion,
  monto,
  tasaIva: '19',
})

describe('Los montos de la nota de débito se leen como se escriben en Chile (S34)', () => {
  it('"15.000" son quince mil pesos, no quince', () => {
    expect(totalDeLosRenglones([renglon('15.000')])).toBe(15000)
    expect(lineasDeLaNotaDeDebito([renglon('15.000')])).toEqual([
      { descripcion: 'Flete no cobrado', cantidad: 1, precioUnitarioBruto: 15000, tasaIva: '19' },
    ])
  })

  it('"1.500", "$ 2.990" y "1500" suman lo que dicen', () => {
    expect(totalDeLosRenglones([renglon('1.500'), renglon('$ 2.990'), renglon('1500')])).toBe(5990)
  })

  it('lo que no se entiende o no tiene con qué se cobra no va en la nota', () => {
    const renglones = [renglon('abc'), renglon('0'), renglon('5.000', '  '), renglon('2.000', 'Interés')]
    expect(renglonesQueCobran(renglones).map((r) => r.descripcion)).toEqual(['Interés'])
    expect(lineasDeLaNotaDeDebito(renglones)).toHaveLength(1)
  })
})
