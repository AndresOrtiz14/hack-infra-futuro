import { describe, expect, it } from 'vitest'
import type { Remito } from '../api/despacho'
import type { Termino } from './terminologia'
import { estadoDeLaGuia, limitesDelPeriodo, periodoDe, resumenDeGuias } from './guias-del-periodo'

const GUIA: Termino = {
  singular: 'Guía de despacho',
  plural: 'Guías de despacho',
  min: 'guía de despacho',
  pluralMin: 'guías de despacho',
}
const REPARTO: Termino = { singular: 'Reparto', plural: 'Repartos', min: 'reparto', pluralMin: 'repartos' }

describe('las guías de despacho del período', () => {
  it('el estado se dice en palabras, con el género de la palabra del rubro', () => {
    expect(estadoDeLaGuia('emitido', GUIA)).toEqual({ texto: 'Por facturar', tono: 'green' })
    expect(estadoDeLaGuia('facturado', GUIA).texto).toBe('Facturada')
    expect(estadoDeLaGuia('anulado', GUIA)).toEqual({ texto: 'Anulada', tono: 'red' })
    expect(estadoDeLaGuia('facturado', REPARTO).texto).toBe('Facturado')
    expect(estadoDeLaGuia('anulado', REPARTO).texto).toBe('Anulado')
  })

  it('suma cada estado aparte, y la guía sin precio cuenta pero no suma', () => {
    const guias: Remito[] = [
      { id: 'a', estado: 'emitido', total: 10000 },
      { id: 'b', estado: 'emitido', total: null },
      { id: 'c', estado: 'facturado', total: 2490 },
      { id: 'd', estado: 'anulado', total: 5000 },
    ]
    expect(resumenDeGuias(guias)).toEqual({
      porFacturar: { cantidad: 2, total: 10000 },
      facturadas: { cantidad: 1, total: 2490 },
      anuladas: { cantidad: 1, total: 5000 },
    })
  })

  it('"Este mes" va del primero a hoy y "Mes pasado" del primero al último', () => {
    const hoy = new Date(2026, 9, 18, 15, 0)
    expect(periodoDe('mes', hoy)).toEqual({ desde: '2026-10-01', hasta: '2026-10-18' })
    expect(periodoDe('mesPasado', hoy)).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
  })

  it('el período va de la medianoche de acá al último instante del día, dicho en UTC', () => {
    const { desde, hasta } = limitesDelPeriodo('2026-10-01', '2026-10-31')
    expect(new Date(desde).getTime()).toBe(new Date(2026, 9, 1, 0, 0, 0, 0).getTime())
    expect(new Date(hasta).getTime()).toBe(new Date(2026, 9, 31, 23, 59, 59, 999).getTime())
    expect(desde.endsWith('Z')).toBe(true)
  })
})
