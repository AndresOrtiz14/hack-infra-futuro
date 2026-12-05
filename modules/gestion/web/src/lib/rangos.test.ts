import { describe, expect, it } from 'vitest'
import { diasDe, ventanaDe } from './rangos'

/** Un miércoles cualquiera a media tarde, en hora local. */
const AHORA = new Date(2026, 6, 15, 15, 30, 0)

describe('ventanas de fecha', () => {
  it('"todo" no acota nada', () => {
    expect(ventanaDe('todo', AHORA)).toEqual({})
  })

  it('"hoy" abarca el día completo, no desde este minuto', () => {
    const { desde, hasta } = ventanaDe('hoy', AHORA)
    // La venta de las 09:00 tiene que entrar aunque se mire a las 15:30.
    expect(new Date(desde!).getHours()).toBe(0)
    expect(new Date(hasta!).getHours()).toBe(23)
    expect(new Date(desde!).getDate()).toBe(15)
    expect(new Date(hasta!).getDate()).toBe(15)
  })

  it('"ayer" corta antes de hoy', () => {
    const { desde, hasta } = ventanaDe('ayer', AHORA)
    expect(new Date(desde!).getDate()).toBe(14)
    expect(new Date(hasta!).getDate()).toBe(14)
    // Sin `hasta`, "Ayer" habría mostrado también las ventas de hoy.
    expect(new Date(hasta!).getTime()).toBeLessThan(new Date(2026, 6, 15).getTime())
  })

  it('"semana" son los últimos 7 días contando hoy', () => {
    const { desde, hasta } = ventanaDe('semana', AHORA)
    expect(new Date(desde!).getDate()).toBe(9)
    expect(new Date(desde!).getHours()).toBe(0)
    expect(hasta).toBeUndefined()
  })

  it('"mes" son los últimos 30 días, no el mes del calendario', () => {
    const { desde } = ventanaDe('mes', AHORA)
    expect(new Date(desde!).getMonth()).toBe(5)
    expect(new Date(desde!).getDate()).toBe(16)
  })

  it('las ventanas se van agrandando, nunca al revés', () => {
    const t = (r: Parameters<typeof ventanaDe>[0]) => new Date(ventanaDe(r, AHORA).desde!).getTime()
    expect(t('hoy')).toBeGreaterThan(t('semana'))
    expect(t('semana')).toBeGreaterThan(t('mes'))
    expect(t('mes')).toBeGreaterThan(t('semestre'))
    expect(t('semestre')).toBeGreaterThan(t('anio'))
  })

  it('usa la hora local y no la de UTC', () => {
    // En Chile (UTC-4/-3) el inicio del día local NO es medianoche UTC: si se
    // usara UTC, las ventas de la noche caerían en el día siguiente.
    const { desde } = ventanaDe('hoy', AHORA)
    expect(new Date(desde!).getHours()).toBe(0)
    expect(new Date(desde!).getMinutes()).toBe(0)
  })
})

describe('el rango como días, para el Excel', () => {
  const ahora = new Date(2026, 9, 19, 22, 30) // lunes 19 de octubre, 22:30 de acá

  it('los mismos días que la pantalla, en la hora de acá', () => {
    expect(diasDe('hoy', ahora)).toEqual({ desde: '2026-10-19', hasta: '2026-10-19' })
    expect(diasDe('ayer', ahora)).toEqual({ desde: '2026-10-18', hasta: '2026-10-18' })
    expect(diasDe('semana', ahora)).toEqual({ desde: '2026-10-13', hasta: '2026-10-19' })
    expect(diasDe('mes', ahora)).toEqual({ desde: '2026-09-20', hasta: '2026-10-19' })
    // "Todo" es el último año: lo que se baja de una vez.
    expect(diasDe('todo', ahora)).toEqual({ desde: '2025-10-19', hasta: '2026-10-19' })
  })
})
