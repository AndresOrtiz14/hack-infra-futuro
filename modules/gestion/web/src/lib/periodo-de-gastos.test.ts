import { describe, expect, it } from 'vitest'
import { esDeOtroDia, esDelMes, mesesParaElegir, motivoParaPedirLaClave, rangoDelMes } from './periodo-de-gastos'

describe('el período de los gastos', () => {
  it('ofrece el mes actual y los anteriores, con nombre', () => {
    const meses = mesesParaElegir(new Date(2026, 9, 19), 3)
    expect(meses).toEqual([
      { valor: '2026-10', nombre: 'Este mes' },
      { valor: '2026-09', nombre: 'septiembre 2026' },
      { valor: '2026-08', nombre: 'agosto 2026' },
    ])
  })

  it('el rango del mes llega al último día, también en febrero', () => {
    expect(rangoDelMes('2026-09')).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
    expect(rangoDelMes('2028-02')).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' })
  })

  it('un gasto es del mes por su día, y de otro día si es de antes de hoy', () => {
    expect(esDelMes('2026-09-30', '2026-09')).toBe(true)
    expect(esDelMes('2026-10-01', '2026-09')).toBe(false)
    expect(esDeOtroDia('2026-10-18', '2026-10-19')).toBe(true)
    expect(esDeOtroDia('2026-10-19', '2026-10-19')).toBe(false)
  })
})

describe('el gasto de hoy que pide la clave', () => {
  it('abre la ventana de la clave con lo que dice el servidor', () => {
    const error = Object.assign(new Error('Ese gasto lo anotó otra persona: para anularlo hace falta la clave de un administrador.'), {
      codigo: 'CLAVE_PARA_ANULAR_GASTO',
    })
    expect(motivoParaPedirLaClave(error)).toMatch(/lo anotó otra persona/)
  })

  it('otro error no la abre', () => {
    expect(motivoParaPedirLaClave(Object.assign(new Error('No encontramos ese gasto'), { codigo: 'GASTO_NO_ENCONTRADO' }))).toBeNull()
    expect(motivoParaPedirLaClave(new Error('sin red'))).toBeNull()
    expect(motivoParaPedirLaClave(null)).toBeNull()
  })
})
