import { describe, expect, it } from 'vitest'
import { diasDelPeriodo } from './dia-a-dia'

describe('Los días del gráfico "Día a día"', () => {
  it('rellena con cero los días sin ventas: un solo día vendido ya no es un bloque de lado a lado', () => {
    expect(diasDelPeriodo('2026-09-01', '2026-09-04', [{ dia: '2026-09-03', total: 125405 }])).toEqual([
      { dia: '2026-09-01', total: 0 },
      { dia: '2026-09-02', total: 0 },
      { dia: '2026-09-03', total: 125405 },
      { dia: '2026-09-04', total: 0 },
    ])
  })

  it('cruza el cambio de mes sin saltarse días', () => {
    const dias = diasDelPeriodo('2026-08-30', '2026-09-02', [])
    expect(dias.map((d) => d.dia)).toEqual(['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02'])
  })

  it('en un rango de meses deja solo los días con ventas: tantas barras no se leen', () => {
    const conVentas = [{ dia: '2026-03-10', total: 5000 }]
    expect(diasDelPeriodo('2026-01-01', '2026-12-31', conVentas)).toEqual(conVentas)
  })
})
