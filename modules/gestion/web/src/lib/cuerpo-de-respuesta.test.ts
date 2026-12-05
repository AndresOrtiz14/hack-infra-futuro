import { describe, expect, it } from 'vitest'
import { cuerpoDeRespuesta } from './cuerpo-de-respuesta'

describe('cuerpoDeRespuesta', () => {
  it('lee el JSON', () => {
    expect(cuerpoDeRespuesta('{"resultado":"registrado"}')).toEqual({ resultado: 'registrado' })
  })

  it('un cuerpo vacío es undefined, no un error', () => {
    expect(cuerpoDeRespuesta('')).toBeUndefined()
  })

  it('un texto que no es JSON se devuelve tal cual, sin reventar', () => {
    // Lo que contestaba la entrada de stock: la operación ya se había hecho.
    expect(cuerpoDeRespuesta('registrado')).toBe('registrado')
  })
})
