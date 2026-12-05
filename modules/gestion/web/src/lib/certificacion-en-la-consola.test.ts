import { describe, expect, it } from 'vitest'
import { PASOS_DE_LA_GUIA } from './certificacion'
import { ACCIONES_DE_LA_CONSOLA, PASOS_EN_LA_CONSOLA, enQuePasoVa, tituloEnLaConsola } from './certificacion-en-la-consola'

/** "set" suelto, como palabra: es la jerga que se fue de la consola. */
const JERGA = /(?<!\p{L})set(?!\p{L})/iu

describe('la certificación en la consola', () => {
  it('nombra los mismos ocho pasos de la guía, en el mismo orden', () => {
    expect(Object.keys(PASOS_EN_LA_CONSOLA)).toEqual(PASOS_DE_LA_GUIA.map((p) => p.id))
  })

  it('ni los pasos ni los botones dicen "set"', () => {
    const textos = [
      ...Object.values(PASOS_EN_LA_CONSOLA).map((p) => p.titulo),
      ...Object.values(ACCIONES_DE_LA_CONSOLA).flatMap((a) => Object.values(a)),
    ]
    expect(textos.filter((t) => JERGA.test(t))).toEqual([])
  })

  it('cada botón que hace algo con el SII dice qué hace en una línea corta', () => {
    for (const accion of Object.values(ACCIONES_DE_LA_CONSOLA)) {
      if (!('queHace' in accion)) continue
      expect(accion.queHace.length).toBeLessThanOrEqual(110)
    }
  })

  it('dice en cuál paso va', () => {
    expect(enQuePasoVa('set_emitido')).toBe('Paso 4 de 8')
    expect(enQuePasoVa('completa')).toBe('Autorizado')
    expect(tituloEnLaConsola('set_pedido')).toBe('Pedir al SII los documentos de prueba')
  })
})
