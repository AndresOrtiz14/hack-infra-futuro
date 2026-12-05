import { describe, expect, it } from 'vitest'
import { apagaLaEmision, PALABRA_PARA_APAGAR_LA_EMISION, PREGUNTA_PARA_APAGAR_LA_EMISION } from './apagar-la-emision'
import { escribioLaPalabra } from './palabra-escrita'

/** #139: apagar "Boletas y facturas" con un clic dejaba todas las ventas sin boleta. */
describe('apagar Boletas y facturas', () => {
  it('pide confirmar solo cuando lo guardado apaga la emisión que estaba encendida', () => {
    expect(apagaLaEmision(new Set(['ventas', 'fiscal']), new Set(['ventas']))).toBe(true)
    // Encenderla, dejarla igual o tocar otro módulo no pregunta nada.
    expect(apagaLaEmision(new Set(['ventas']), new Set(['ventas', 'fiscal']))).toBe(false)
    expect(apagaLaEmision(new Set(['ventas', 'fiscal']), new Set(['ventas', 'fiscal']))).toBe(false)
    expect(apagaLaEmision(new Set(['ventas', 'caja']), new Set(['ventas']))).toBe(false)
  })

  it('sigue solo con la palabra escrita, sin importar mayúsculas ni espacios', () => {
    expect(escribioLaPalabra('APAGAR', PALABRA_PARA_APAGAR_LA_EMISION)).toBe(true)
    expect(escribioLaPalabra('  apagar ', PALABRA_PARA_APAGAR_LA_EMISION)).toBe(true)
    expect(escribioLaPalabra('', PALABRA_PARA_APAGAR_LA_EMISION)).toBe(false)
    expect(escribioLaPalabra('apaga', PALABRA_PARA_APAGAR_LA_EMISION)).toBe(false)
    expect(escribioLaPalabra('sí', PALABRA_PARA_APAGAR_LA_EMISION)).toBe(false)
  })

  it('el cuadro dice qué se pierde y qué escribir, y lo seguro es volver', () => {
    expect(PREGUNTA_PARA_APAGAR_LA_EMISION.texto).toContain('ninguna venta sale con boleta')
    expect(PREGUNTA_PARA_APAGAR_LA_EMISION.texto).toContain('escribe APAGAR')
    expect(PREGUNTA_PARA_APAGAR_LA_EMISION.escribir).toBe('APAGAR')
    expect(PREGUNTA_PARA_APAGAR_LA_EMISION.volverEsLoSeguro).toBe(true)
  })
})
