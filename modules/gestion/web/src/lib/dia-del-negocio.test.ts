import { describe, expect, it } from 'vitest'
import { alDiaDelNegocio, finDelDiaEnPalabras, minutosDelCorte, mismoDiaDelNegocio } from './dia-del-negocio'
import { diasDe, ventanaDe } from './rangos'
import { limitesDelPeriodo } from './guias-del-periodo'

/** Sábado 17 de octubre a la 01:30, en hora local: la botillería sigue en la noche del viernes. */
const MADRUGADA = new Date(2026, 9, 17, 1, 30)

describe('el día del negocio', () => {
  it('con el día terminando a las 05:00, la 01:30 del sábado es del viernes', () => {
    expect(alDiaDelNegocio(MADRUGADA, '05:00').getDate()).toBe(16)
    expect(mismoDiaDelNegocio(MADRUGADA, new Date(2026, 9, 16, 22, 0), '05:00')).toBe(true)
    // A medianoche, como siempre: la 01:30 ya es sábado.
    expect(mismoDiaDelNegocio(MADRUGADA, new Date(2026, 9, 16, 22, 0), '00:00')).toBe(false)
    expect(mismoDiaDelNegocio(MADRUGADA, new Date(2026, 9, 16, 22, 0), undefined)).toBe(false)
  })

  it('"hoy" a la 01:30 va de las 05:00 del viernes a las 04:59 del sábado', () => {
    const { desde, hasta } = ventanaDe('hoy', MADRUGADA, '05:00')
    expect(new Date(desde!)).toEqual(new Date(2026, 9, 16, 5, 0, 0, 0))
    expect(new Date(hasta!)).toEqual(new Date(2026, 9, 17, 4, 59, 59, 999))
  })

  it('sin hora (un servidor de antes) "hoy" es el día del calendario', () => {
    const { desde } = ventanaDe('hoy', MADRUGADA)
    expect(new Date(desde!)).toEqual(new Date(2026, 9, 17, 0, 0, 0, 0))
  })

  it('el Excel de "hoy" a la 01:30 baja el viernes', () => {
    expect(diasDe('hoy', MADRUGADA, '05:00')).toEqual({ desde: '2026-10-16', hasta: '2026-10-16' })
    expect(diasDe('hoy', MADRUGADA)).toEqual({ desde: '2026-10-17', hasta: '2026-10-17' })
  })

  it('el período de Reportes se corre con la hora del negocio', () => {
    const { desde, hasta } = limitesDelPeriodo('2026-10-16', '2026-10-16', '05:00')
    expect(new Date(desde)).toEqual(new Date(2026, 9, 16, 5, 0, 0, 0))
    expect(new Date(hasta)).toEqual(new Date(2026, 9, 17, 4, 59, 59, 999))
  })

  it('una hora que no se entiende es la medianoche', () => {
    expect(minutosDelCorte('25:00')).toBe(0)
    expect(minutosDelCorte('13:00')).toBe(0)
    expect(minutosDelCorte('05:30')).toBe(330)
    expect(finDelDiaEnPalabras('00:00')).toBe('a medianoche, como el calendario')
    expect(finDelDiaEnPalabras('05:00')).toBe('a las 05:00 de la mañana siguiente')
  })
})
