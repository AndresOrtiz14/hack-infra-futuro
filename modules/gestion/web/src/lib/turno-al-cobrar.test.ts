import { describe, expect, it } from 'vitest'
import { seCerroLaCajaAlCobrar, hayQuePreguntarPorLaCajaCerrada, montoParaAbrirDesdeVender } from './turno-al-cobrar'

describe('seCerroLaCajaAlCobrar', () => {
  it('frena si la pantalla la creía abierta y ya está cerrada', () => {
    expect(seCerroLaCajaAlCobrar(true, false)).toBe(true)
  })

  it('no frena si sigue abierta', () => {
    expect(seCerroLaCajaAlCobrar(true, true)).toBe(false)
  })

  it('no frena si ya se sabía cerrada: el segundo toque cobra', () => {
    expect(seCerroLaCajaAlCobrar(false, false)).toBe(false)
  })

  it('no frena si no se pudo preguntar', () => {
    expect(seCerroLaCajaAlCobrar(true, null)).toBe(false)
    expect(seCerroLaCajaAlCobrar(null, false)).toBe(false)
    expect(seCerroLaCajaAlCobrar(undefined, false)).toBe(false)
  })
})

describe('Vender con la caja cerrada se pregunta (auditoría del 03-11-2026)', () => {
  const base = { hayTurno: false, usaCaja: true, fiado: false, yaDijoQueCobraSinAbrir: false }

  it('con la caja cerrada en un local que usa la caja, pregunta antes de cobrar', () => {
    expect(hayQuePreguntarPorLaCajaCerrada(base)).toBe(true)
  })

  it('una vez que dijo que cobra sin abrir, no vuelve a preguntar', () => {
    expect(hayQuePreguntarPorLaCajaCerrada({ ...base, yaDijoQueCobraSinAbrir: true })).toBe(false)
  })

  it('no pregunta con la caja abierta, en un fiado, ni donde nunca se abrió la caja o no se sabe', () => {
    expect(hayQuePreguntarPorLaCajaCerrada({ ...base, hayTurno: true })).toBe(false)
    expect(hayQuePreguntarPorLaCajaCerrada({ ...base, hayTurno: null })).toBe(false)
    expect(hayQuePreguntarPorLaCajaCerrada({ ...base, fiado: true })).toBe(false)
    expect(hayQuePreguntarPorLaCajaCerrada({ ...base, usaCaja: false })).toBe(false)
    expect(hayQuePreguntarPorLaCajaCerrada({ ...base, usaCaja: null })).toBe(false)
  })

  it('propone abrir con lo que la caja tiene anotado', () => {
    expect(montoParaAbrirDesdeVender(20000)).toBe(20000)
    expect(montoParaAbrirDesdeVender(null)).toBe(0)
    expect(montoParaAbrirDesdeVender(-500)).toBe(0)
  })
})
