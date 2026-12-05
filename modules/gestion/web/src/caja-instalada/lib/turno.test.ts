import { describe, expect, it } from 'vitest'
import { AVISO_CAJA_CERRADA, AVISO_CERRADA_EN_OTRO_EQUIPO, alCobrar, vendeConLaCajaCerrada } from './turno'

describe('sin caja abierta no se vende', () => {
  it('Vender se muestra cerrada solo cuando se sabe que no hay turno', () => {
    expect(vendeConLaCajaCerrada(false)).toBe(true)
    expect(vendeConLaCajaCerrada(true)).toBe(false)
    // Mientras se pregunta, o si no se pudo, no se tapa la venta.
    expect(vendeConLaCajaCerrada(null)).toBe(false)
    expect(vendeConLaCajaCerrada(undefined)).toBe(false)
  })

  it('con la caja abierta al cobrar, se cobra', () => {
    expect(alCobrar(true, true)).toEqual({ sigue: true })
  })

  it('SE CERRÓ EN OTRO EQUIPO mientras se vendía: no se manda, y se dice por qué', () => {
    expect(alCobrar(true, false)).toEqual({ sigue: false, aviso: AVISO_CERRADA_EN_OTRO_EQUIPO })
  })

  it('cerrada frena siempre, no solo la primera vez como en el mostrador', () => {
    expect(alCobrar(false, false)).toEqual({ sigue: false, aviso: AVISO_CAJA_CERRADA })
    expect(alCobrar(null, false)).toEqual({ sigue: false, aviso: AVISO_CAJA_CERRADA })
  })

  it('si no se pudo preguntar, decide el servidor', () => {
    expect(alCobrar(true, null)).toEqual({ sigue: true })
  })
})
