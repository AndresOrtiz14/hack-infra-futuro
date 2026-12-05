import { describe, expect, it } from 'vitest'
import { VISTAS_DE_REPARTO, VISTAS_DE_VENTAS, VISTAS_POR_HORA, horasDelGrafico, horasSeguidas } from './vistas-de-graficos'

describe('las vistas de los gráficos del Resumen', () => {
  it('LA DE SIEMPRE VA PRIMERO: las ventas abren en línea, lo demás en barras', () => {
    // El Resumen toma la primera de cada lista al abrir. Si alguien reordena, cambia lo que ve todo el mundo.
    expect(VISTAS_DE_VENTAS[0].id).toBe('linea')
    expect(VISTAS_POR_HORA[0].id).toBe('barras')
    expect(VISTAS_DE_REPARTO[0].id).toBe('barras')
  })

  it('LAS VENTAS: línea primero y barras de segunda (pedido del 04-11-2026)', () => {
    expect(VISTAS_DE_VENTAS.map((v) => v.label)).toEqual(['Línea', 'Barras'])
  })

  it('las horas se pueden ver como línea y los repartos como rueda', () => {
    expect(VISTAS_POR_HORA.map((v) => v.id)).toEqual(['barras', 'linea'])
    expect(VISTAS_DE_REPARTO.map((v) => v.id)).toEqual(['barras', 'rueda'])
  })
})

describe('las horas del día como línea', () => {
  it('LAS HORAS VACÍAS DE EN MEDIO VAN EN CERO: la línea no inventa ventas a las 12', () => {
    const filas = [
      { hora: 10, total: 5000, documentos: 2 },
      { hora: 13, total: 9000, documentos: 3 },
    ]
    expect(horasSeguidas(filas)).toEqual([
      { hora: 10, total: 5000 },
      { hora: 11, total: 0 },
      { hora: 12, total: 0 },
      { hora: 13, total: 9000 },
    ])
  })

  it('va de la primera a la última hora con ventas, aunque lleguen desordenadas', () => {
    const horas = horasSeguidas([{ hora: 21, total: 1 }, { hora: 19, total: 2 }]).map((f) => f.hora)
    expect(horas).toEqual([19, 20, 21])
  })

  it('sin ventas no hay horas', () => {
    expect(horasSeguidas([])).toEqual([])
  })
})

describe('las horas que dibuja "A qué hora vendes"', () => {
  it('CON VENTAS A UNA SOLA HORA suma aire alrededor: la única barra ocupaba todo el ancho', () => {
    const horas = horasDelGrafico([{ hora: 21, total: 32960 }])
    expect(horas.map((h) => h.hora)).toEqual([16, 17, 18, 19, 20, 21, 22, 23])
    expect(horas.find((h) => h.hora === 21)?.total).toBe(32960)
    expect(horas.filter((h) => h.total > 0)).toHaveLength(1)
  })

  it('reparte el aire antes y después, sin salir del día', () => {
    expect(horasDelGrafico([{ hora: 12, total: 1 }]).map((h) => h.hora)).toEqual([8, 9, 10, 11, 12, 13, 14, 15])
    expect(horasDelGrafico([{ hora: 0, total: 1 }]).map((h) => h.hora)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })

  it('con ocho horas o más, quedan las de siempre', () => {
    const filas = [{ hora: 9, total: 1 }, { hora: 18, total: 2 }]
    expect(horasDelGrafico(filas)).toEqual(horasSeguidas(filas))
  })

  it('sin ventas no hay horas', () => {
    expect(horasDelGrafico([])).toEqual([])
  })
})
