import { describe, expect, it } from 'vitest'
import { clp, montoCorto, porcentaje } from './format'

describe('La plata en pantalla', () => {
  it('con separador de miles chileno', () => {
    expect(clp(1234)).toBe('$1.234')
    expect(clp(887721)).toBe('$887.721')
  })

  it('sin centavos: lo vendido por kilo deja decimales y el peso no tiene', () => {
    expect(clp(61371.75)).toBe('$61.372')
    expect(clp(887721.25)).toBe('$887.721')
  })

  it('lo negativo con el signo antes del peso', () => {
    expect(clp(-426947)).toBe('-$426.947')
  })

  it('sin monto es $0, y un redondeo a cero no queda negativo', () => {
    expect(clp(null)).toBe('$0')
    expect(clp(undefined)).toBe('$0')
    expect(clp(-0.4)).toBe('$0')
  })
})

describe('montoCorto', () => {
  it('ESCRIBE "mil" Y NO "k": "$108k" no es como se dice la plata en Chile', () => {
    expect(montoCorto(108_400)).toBe('$108 mil')
  })

  it('los millones van con coma y MM', () => {
    expect(montoCorto(1_250_000)).toBe('$1,3 MM')
  })

  it('bajo diez mil va el monto completo', () => {
    expect(montoCorto(9_990)).toBe('$9.990')
  })
})

describe('porcentaje', () => {
  it('VA CON COMA DECIMAL: "2.9%" usa el punto que acá separa los miles', () => {
    expect(porcentaje(2.9)).toBe('2,9%')
  })

  it('a lo más un decimal, y sin decimales cuando es entero', () => {
    expect(porcentaje(33.333)).toBe('33,3%')
    expect(porcentaje(25)).toBe('25%')
  })
})
