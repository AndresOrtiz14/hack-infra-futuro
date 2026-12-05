import { describe, expect, it } from 'vitest'
import { cantidadDelRenglon, siLaConsultaFalla } from './boleta-publica'

describe('la cantidad en la consulta pública', () => {
  it('LO FRACCIONADO VA CON COMA: "× 0.5" se lee como quinientos', () => {
    expect(cantidadDelRenglon(0.5)).toBe('× 0,5')
  })

  it('una unidad no se escribe', () => {
    expect(cantidadDelRenglon(1)).toBeNull()
  })

  it('las cantidades enteras van tal cual', () => {
    expect(cantidadDelRenglon(3)).toBe('× 3')
  })
})

describe('siLaConsultaFalla', () => {
  it('con demasiadas consultas pide esperar, con lo que dijo el servidor', () => {
    expect(siLaConsultaFalla(429, { mensaje: 'Demasiadas consultas. Espera un minuto.' })).toEqual({
      tipo: 'espera',
      mensaje: 'Demasiadas consultas. Espera un minuto.',
    })
  })

  it('el tope de Nest, que viene en inglés, se dice en castellano', () => {
    const fallo = siLaConsultaFalla(429, { message: 'ThrottlerException: Too Many Requests' })
    expect(fallo.tipo).toBe('espera')
    expect(fallo.tipo === 'espera' && fallo.mensaje).toMatch(/^Demasiados intentos/)
  })

  it('lo demás sigue siendo "no encontramos este documento"', () => {
    expect(siLaConsultaFalla(404, { message: 'No encontrada' })).toEqual({ tipo: 'no_encontrada' })
    expect(siLaConsultaFalla(500, null)).toEqual({ tipo: 'no_encontrada' })
  })
})
