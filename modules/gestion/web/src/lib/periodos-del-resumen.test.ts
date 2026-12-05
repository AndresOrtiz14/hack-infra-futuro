import { describe, expect, it } from 'vitest'
import { diasDelMes, inicioDelPeriodo, mesesDeEneroADiciembre, mesesDelSemestre, semanaDeLunesADomingo } from './periodos-del-resumen'

const etiquetas = (hoy: Date) => semanaDeLunesADomingo(hoy).map((d) => d.label)
const futuros = (hoy: Date) => semanaDeLunesADomingo(hoy).filter((d) => d.futuro).map((d) => d.label)

describe('la semana de la ficha de ventas de hoy', () => {
  it('VA DE LUNES A DOMINGO y el día de hoy se llama "hoy": un miércoles', () => {
    const miercoles = new Date(2026, 10, 4, 21, 30)
    expect(etiquetas(miercoles)).toEqual(['lun', 'mar', 'hoy', 'jue', 'vie', 'sáb', 'dom'])
  })

  it('los días que todavía no llegan se marcan, para no dibujarlos en cero', () => {
    expect(futuros(new Date(2026, 10, 4))).toEqual(['jue', 'vie', 'sáb', 'dom'])
  })

  it('el lunes, hoy va primero y el resto de la semana todavía no llega', () => {
    const lunes = new Date(2026, 10, 2)
    expect(etiquetas(lunes)).toEqual(['hoy', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'])
    expect(futuros(lunes)).toHaveLength(6)
  })

  it('el domingo, hoy va al final y la semana está completa', () => {
    const domingo = new Date(2026, 10, 8)
    expect(etiquetas(domingo)).toEqual(['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'hoy'])
    expect(futuros(domingo)).toEqual([])
  })

  it('las fechas son las de esta semana, aunque cambie de mes', () => {
    // Domingo 1 de noviembre: su lunes es el 26 de octubre.
    const dias = semanaDeLunesADomingo(new Date(2026, 10, 1))
    expect(dias[0].fecha).toEqual(new Date(2026, 9, 26))
    expect(dias[6].fecha).toEqual(new Date(2026, 10, 1))
  })
})

describe('el año del gráfico de ventas', () => {
  it('VA DE ENERO A DICIEMBRE del año en curso, no los últimos doce meses corridos', () => {
    const meses = mesesDeEneroADiciembre(new Date(2026, 10, 4))
    expect(meses).toHaveLength(12)
    expect(meses[0].fecha).toEqual(new Date(2026, 0, 1))
    expect(meses[11].fecha).toEqual(new Date(2026, 11, 1))
    expect(meses[0].label.startsWith('ene')).toBe(true)
    expect(meses[11].label.startsWith('dic')).toBe(true)
  })

  it('el mes de hoy se marca y conserva su nombre; los que no llegan, sin dato', () => {
    const meses = mesesDeEneroADiciembre(new Date(2026, 10, 4))
    expect(meses.filter((m) => m.esEste).map((m) => m.fecha.getMonth())).toEqual([10])
    expect(meses[10].label.startsWith('nov')).toBe(true)
    expect(meses.filter((m) => m.futuro).map((m) => m.fecha.getMonth())).toEqual([11])
  })

  it('en enero, todo el resto del año todavía no llega', () => {
    expect(mesesDeEneroADiciembre(new Date(2027, 0, 15)).filter((m) => m.futuro)).toHaveLength(11)
  })
})

describe('el mes del gráfico de ventas', () => {
  it('VA DEL 1 AL ÚLTIMO DÍA del mes en curso, con hoy rotulado "hoy"', () => {
    const dias = diasDelMes(new Date(2026, 10, 4))
    expect(dias).toHaveLength(30)
    expect(dias[0].fecha).toEqual(new Date(2026, 10, 1))
    expect(dias[29].fecha).toEqual(new Date(2026, 10, 30))
    expect(dias[3].label).toBe('hoy')
    expect(dias.filter((d) => d.futuro)).toHaveLength(26)
  })

  it('escribe el 1, cada cinco días y hoy, y calla el número pegado a "hoy" para que no se pisen', () => {
    const conNumero = diasDelMes(new Date(2026, 10, 4)).filter((d) => d.conLabel).map((d) => d.label)
    expect(conNumero).toEqual(['1', 'hoy', '10', '15', '20', '25', '30'])
  })

  it('un mes de 31 días y uno de 28 tienen sus días, ni uno más', () => {
    expect(diasDelMes(new Date(2026, 11, 31))).toHaveLength(31)
    expect(diasDelMes(new Date(2026, 1, 10))).toHaveLength(28)
  })
})

describe('el semestre del gráfico de ventas', () => {
  it('EN NOVIEMBRE es de julio a diciembre, y diciembre todavía no llega', () => {
    const meses = mesesDelSemestre(new Date(2026, 10, 4))
    expect(meses.map((m) => m.fecha.getMonth())).toEqual([6, 7, 8, 9, 10, 11])
    expect(meses.filter((m) => m.futuro).map((m) => m.fecha.getMonth())).toEqual([11])
  })

  it('EN MARZO es de enero a junio', () => {
    expect(mesesDelSemestre(new Date(2026, 2, 15)).map((m) => m.fecha.getMonth())).toEqual([0, 1, 2, 3, 4, 5])
  })
})

describe('desde cuándo cuenta cada período, para que "Lo más vendido" mire lo mismo que el gráfico', () => {
  const miercoles = new Date(2026, 10, 4)
  it('la semana desde el lunes, el mes desde el 1, el semestre desde julio y el año desde enero', () => {
    expect(inicioDelPeriodo('semana', miercoles)).toEqual(new Date(2026, 10, 2))
    expect(inicioDelPeriodo('mes', miercoles)).toEqual(new Date(2026, 10, 1))
    expect(inicioDelPeriodo('semestre', miercoles)).toEqual(new Date(2026, 6, 1))
    expect(inicioDelPeriodo('anual', miercoles)).toEqual(new Date(2026, 0, 1))
  })
})
