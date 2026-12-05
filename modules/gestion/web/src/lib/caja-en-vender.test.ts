import { describe, expect, it } from 'vitest'
import { cajaEnVender } from './caja-en-vender'

const LUNES_14 = new Date(2026, 8, 14, 18, 30)

describe('la caja vista desde Vender', () => {
  it('abierta hoy: dice el día y no avisa', () => {
    const c = cajaEnVender(new Date(2026, 8, 14, 9, 15).toISOString(), LUNES_14)
    expect(c).toEqual({ texto: 'caja abierta desde hoy a las 09:15', aviso: null })
  })

  it('abierta desde ayer y pasó más de un turno: dice ayer y avisa que no se cerró', () => {
    const c = cajaEnVender(new Date(2026, 8, 13, 4, 38).toISOString(), LUNES_14)
    expect(c?.texto).toBe('caja abierta desde ayer a las 04:38')
    expect(c?.aviso).toMatch(/no se cerró ese día/)
  })

  it('el bar que abrió a las 18:00 y pasó la medianoche no recibe el aviso', () => {
    const c = cajaEnVender(new Date(2026, 8, 13, 18, 0).toISOString(), new Date(2026, 8, 14, 0, 5))
    expect(c?.aviso).toBeNull()
  })

  it('con la caja cerrada no dice nada', () => {
    expect(cajaEnVender(null, LUNES_14)).toBeNull()
  })
})
