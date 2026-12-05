import { afterEach, describe, expect, it, vi } from 'vitest'
import { tamanoDeLetraPuesto } from './useTamanoDeLetra'

/** Un <html> de mentira, para no depender del navegador. */
const conClases = (...clases: string[]) =>
  vi.stubGlobal('document', {
    documentElement: { classList: { contains: (c: string) => clases.includes(c) } },
  })

afterEach(() => vi.unstubAllGlobals())

describe('El tamaño de letra que está puesto', () => {
  it('sale de la clase del html y no de lo que se guardó', () => {
    conClases()
    expect(tamanoDeLetraPuesto()).toBe('normal')
    conClases('letra-grande')
    expect(tamanoDeLetraPuesto()).toBe('grande')
    conClases('letra-muy-grande')
    expect(tamanoDeLetraPuesto()).toBe('muy-grande')
  })

  it('con las dos puestas manda la más grande, que es lo que se ve', () => {
    conClases('letra-grande', 'letra-muy-grande')
    expect(tamanoDeLetraPuesto()).toBe('muy-grande')
  })
})
