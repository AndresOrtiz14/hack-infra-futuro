import { describe, expect, it } from 'vitest'
import { digitoVerificador, formatearRut, normalizarRut, pareceDePersona, rutValido } from './rut'

describe('digitoVerificador', () => {
  it('calcula el dígito por módulo 11', () => {
    expect(digitoVerificador('12345678')).toBe('5')
    expect(digitoVerificador('76123456')).toBe('0')
  })

  it('el resto 10 es la K, que es lo que casi siempre se implementa mal', () => {
    expect(digitoVerificador('21284604')).toBe('K')
  })
})

describe('rutValido', () => {
  it('acepta uno bien escrito, con o sin puntos', () => {
    expect(rutValido('12.345.678-5')).toBe(true)
    expect(rutValido('123456785')).toBe(true)
    expect(rutValido('12345678-5')).toBe(true)
  })

  it('acepta la K en minúscula: nadie la escribe en mayúscula', () => {
    expect(rutValido('21.284.604-k')).toBe(true)
  })

  it('RECHAZA uno con el dígito cambiado', () => {
    // Es el caso que importa: se ve bien, tiene la forma correcta, y es falso.
    expect(rutValido('12.345.678-9')).toBe(false)
  })

  it('rechaza lo que no tiene forma de RUT', () => {
    expect(rutValido('')).toBe(false)
    expect(rutValido('5')).toBe(false)
    expect(rutValido('123-4')).toBe(false)
    expect(rutValido('1234567890123-5')).toBe(false)
  })
})

describe('formatearRut', () => {
  it('lo escribe como se lee en Chile', () => {
    expect(formatearRut('123456785')).toBe('12.345.678-5')
    expect(formatearRut('76123456 0')).toBe('76.123.456-0')
  })

  it('mientras se escribe no estorba', () => {
    expect(formatearRut('1')).toBe('1')
    expect(formatearRut('12')).toBe('1-2')
  })
})

describe('normalizarRut', () => {
  it('lo deja como lo espera el SII: sin puntos y con guion', () => {
    expect(normalizarRut('12.345.678-5')).toBe('12345678-5')
    expect(normalizarRut('21284604k')).toBe('21284604-K')
  })
})

describe('pareceDePersona', () => {
  it('bajo 50 millones es de persona', () => {
    expect(pareceDePersona('12.345.678-5')).toBe(true)
  })

  it('de 50 millones para arriba es de empresa', () => {
    expect(pareceDePersona('76.123.456-0')).toBe(false)
    expect(pareceDePersona('90.749.000-9')).toBe(false)
  })

  it('sin un RUT completo no opina', () => {
    // Mientras se escribe no hay que decirle nada: todavía no terminó.
    expect(pareceDePersona('12.345')).toBeNull()
    expect(pareceDePersona('')).toBeNull()
  })
})
