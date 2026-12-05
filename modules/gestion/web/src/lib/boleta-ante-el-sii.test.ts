import { describe, expect, it } from 'vitest'
import { avisoDeLasBoletas, estadoDeLaVenta, lineaDeLasBoletas, queHacerConLaBoleta } from './boleta-ante-el-sii'

describe('estadoDeLaVenta: en qué va la boleta, en palabras del mostrador', () => {
  it('ya no dice "emitida" a secas: dice si el SII la aceptó, si espera o si se trabó', () => {
    expect(estadoDeLaVenta({ estado: 'emitida', estadoSii: 'aceptada' })).toEqual({ texto: 'aceptada por el SII', tono: 'green' })
    expect(estadoDeLaVenta({ estado: 'emitida', estadoSii: 'esperando' })).toEqual({ texto: 'esperando al SII', tono: 'gray' })
    expect(estadoDeLaVenta({ estado: 'emitida', estadoSii: 'trabada' })).toEqual({ texto: 'trabada', tono: 'red' })
    expect(estadoDeLaVenta({ estado: 'emitida', estadoSii: 'sin_boleta' })).toEqual({ texto: 'sin boleta', tono: 'amber' })
    expect(estadoDeLaVenta({ estado: 'congelada', estadoSii: 'rechazada' }).texto).toBe('no aceptada por el SII')
  })

  it('la venta que el SII no aceptó lo dice así, con o sin estadoSii (antes decía "rechazada", que se lee como error)', () => {
    expect(estadoDeLaVenta({ estado: 'rechazada' })).toEqual({ texto: 'no aceptada por el SII', tono: 'red' })
    expect(estadoDeLaVenta({ estado: 'rechazada', estadoSii: 'rechazada' }).texto).toBe('no aceptada por el SII')
  })

  it('con un servidor anterior (sin estadoSii) dice lo de siempre', () => {
    expect(estadoDeLaVenta({ estado: 'emitida' })).toEqual({ texto: 'emitida', tono: 'green' })
    expect(estadoDeLaVenta({ estado: 'congelada', estadoSii: null }).texto).toBe('aceptada en el SII')
  })

  it('la anulada y el borrador se dicen como siempre, aunque traigan estado del SII', () => {
    expect(estadoDeLaVenta({ estado: 'anulada', estadoSii: 'trabada' }).texto).toBe('anulada')
    expect(estadoDeLaVenta({ estado: 'borrador' }).texto).toBe('borrador')
  })
})

describe('queHacerConLaBoleta: el detalle explica y, si se puede, ofrece emitirla', () => {
  it('sin boleta y el sistema se rindió: el administrador ve el botón', () => {
    expect(queHacerConLaBoleta({ estado: 'emitida', estadoSii: 'sin_boleta', boletaSePuedeEmitir: true }, true)?.conBoton).toBe(true)
  })

  it('el cajero no ve el botón: se le dice que avise', () => {
    const que = queHacerConLaBoleta({ estado: 'emitida', estadoSii: 'sin_boleta', boletaSePuedeEmitir: true }, false)
    expect(que?.conBoton).toBe(false)
    expect(que?.texto).toContain('Avísale al administrador')
  })

  it('mientras el sistema lo sigue intentando no hay botón: sale sola apenas haya folios', () => {
    const que = queHacerConLaBoleta({ estado: 'emitida', estadoSii: 'sin_boleta', boletaSePuedeEmitir: false }, true)
    expect(que?.conBoton).toBe(false)
    expect(que?.texto).toContain('sale sola')
  })

  it('trabada: lo arreglamos nosotros, con el correo', () => {
    expect(queHacerConLaBoleta({ estado: 'emitida', estadoSii: 'trabada' }, true)?.texto).toContain('escríbenos a')
  })

  it('aceptada o esperando: nada que explicar', () => {
    expect(queHacerConLaBoleta({ estado: 'emitida', estadoSii: 'aceptada' }, true)).toBeNull()
    expect(queHacerConLaBoleta({ estado: 'emitida', estadoSii: 'esperando' }, true)).toBeNull()
  })
})

describe('el aviso del Resumen', () => {
  it('sin nada trabado no hay aviso, y la línea no dice nada', () => {
    expect(avisoDeLasBoletas({ trabadas: 0, sinBoleta: 0, paraEmitir: 0 })).toBeNull()
    expect(lineaDeLasBoletas({ trabadas: 0, sinBoleta: 0, paraEmitir: 0 })).toBeNull()
    expect(lineaDeLasBoletas(null)).toBeNull()
  })

  it('con ventas sin boleta: lo dice, ofrece emitirlas y separa las que salen solas', () => {
    const aviso = avisoDeLasBoletas({ trabadas: 0, sinBoleta: 3, paraEmitir: 2 })
    expect(aviso?.emitibles).toBe(2)
    expect(aviso?.textoDelBoton).toBe('Emitir las 2 ventas sin boleta')
    expect(aviso?.parrafos[0]).toBe(
      '3 ventas quedaron sin boleta: se cobraron, pero su documento no se armó, casi siempre porque se acabaron los folios.',
    )
    expect(aviso?.parrafos).toContain('Una todavía la está intentando el sistema solo: sale apenas haya folios.')
    expect(lineaDeLasBoletas({ trabadas: 0, sinBoleta: 1, paraEmitir: 1 })).toBe('1 venta quedó sin boleta')
  })

  it('con boletas trabadas: lo arreglamos nosotros, sin botón', () => {
    const aviso = avisoDeLasBoletas({ trabadas: 2, sinBoleta: 0, paraEmitir: 0 })
    expect(aviso?.emitibles).toBe(0)
    expect(aviso?.parrafos[0]).toContain('2 boletas no han llegado al SII')
    expect(lineaDeLasBoletas({ trabadas: 1, sinBoleta: 0, paraEmitir: 0 })).toBe('1 boleta no ha llegado al SII')
  })
})
