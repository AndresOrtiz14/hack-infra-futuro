import { describe, expect, it } from 'vitest'
import { cierreDeLaFicha, topeEscrito } from './guardar-ficha-de-cliente'

describe('cierreDeLaFicha', () => {
  it('cambiar solo el tope avisa y recarga, para que al reabrir se vea el tope nuevo', () => {
    expect(cierreDeLaFicha({ topeCambiado: true, fichaCambiada: false })).toEqual({
      aviso: 'Tope de fiado guardado',
      recargar: true,
    })
  })

  it('cambiar la ficha avisa y recarga', () => {
    expect(cierreDeLaFicha({ topeCambiado: false, fichaCambiada: true })).toEqual({
      aviso: 'Cliente actualizado',
      recargar: true,
    })
    expect(cierreDeLaFicha({ topeCambiado: true, fichaCambiada: true }).recargar).toBe(true)
  })

  it('sin cambios se cierra callada', () => {
    expect(cierreDeLaFicha({ topeCambiado: false, fichaCambiada: false })).toEqual({
      aviso: null,
      recargar: false,
    })
  })
})

describe('topeEscrito', () => {
  it('vacío es sin tope y 0 es no fiarle nada', () => {
    expect(topeEscrito('  ')).toBeNull()
    expect(topeEscrito('0')).toBe(0)
  })

  it('redondea y no deja negativos', () => {
    expect(topeEscrito('20000')).toBe(20000)
    expect(topeEscrito('-5')).toBe(0)
  })

  it('lo que no es número no se manda', () => {
    expect(topeEscrito('abc')).toBeUndefined()
  })
})
