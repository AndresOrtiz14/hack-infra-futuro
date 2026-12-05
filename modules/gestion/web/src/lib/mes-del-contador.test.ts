import { describe, expect, it } from 'vitest'
import { diasDelMes, mesPasado } from './mes-del-contador'

describe('Para el contador', () => {
  it('parte en el mes pasado, que es el que pide el contador a principio de mes', () => {
    expect(mesPasado('2026-10-24')).toBe('2026-09')
    expect(mesPasado('2027-01-05')).toBe('2026-12')
  })

  it('el mes va del primer al último día', () => {
    expect(diasDelMes('2026-09')).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
    expect(diasDelMes('2028-02')).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' })
  })
})
