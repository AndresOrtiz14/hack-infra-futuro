import { describe, expect, it } from 'vitest'
import { bloqueEntre, calcular, cantidadDeLaCelda, estaEnElBloque, filasQueCaben, leerPegado, pesosDeLaCelda } from './celdas'

describe('calcular', () => {
  it('respeta el orden de las operaciones y los paréntesis', () => {
    expect(calcular('2+3*4')).toBe(14)
    expect(calcular('(2+3)*4')).toBe(20)
    expect(calcular('100-30-20')).toBe(50)
    expect(calcular('-5+8')).toBe(3)
  })

  it('lee los números a la chilena', () => {
    expect(calcular('1.290*2')).toBe(2580)
    expect(calcular('$1.000 * 1,19')).toBe(1190)
  })

  it('lo que no es una cuenta no es nada, y no corre código', () => {
    for (const texto of ['', '2+', '(2+3', '5/0', 'alert(1)', '2**3', '1;2']) expect(calcular(texto)).toBeNull()
  })
})

describe('pesosDeLaCelda', () => {
  it('el número, la cuenta y el porcentaje sobre lo que hay, a $10', () => {
    expect(pesosDeLaCelda('1.500', 900)).toBe(1500)
    expect(pesosDeLaCelda('=1290*2', 900)).toBe(2580)
    expect(pesosDeLaCelda('+10%', 1290)).toBe(1420)
    expect(pesosDeLaCelda('-5%', 1290)).toBe(1230)
  })

  it('no adivina: el porcentaje sin signo, sin precio o que lo deja en cero', () => {
    expect(pesosDeLaCelda('10%', 1290)).toBeNull()
    expect(pesosDeLaCelda('+10%', null)).toBeNull()
    expect(pesosDeLaCelda('-100%', 1290)).toBeNull()
    expect(pesosDeLaCelda('=5-10', 1290)).toBeNull()
    expect(pesosDeLaCelda('mil', 1290)).toBeNull()
  })
})

describe('cantidadDeLaCelda', () => {
  it('lo que se cuenta, lo que se pesa y la cuenta de las cajas', () => {
    expect(cantidadDeLaCelda('1.500', { porUnidad: true })).toBe(1500)
    expect(cantidadDeLaCelda('1,5', { porUnidad: false })).toBe(1.5)
    expect(cantidadDeLaCelda('+12', { porUnidad: true })).toBe(12)
    expect(cantidadDeLaCelda('=6*4', { porUnidad: true })).toBe(24)
    expect(cantidadDeLaCelda('-3', { porUnidad: true })).toBeNull()
  })
})

describe('leerPegado', () => {
  it('una columna de Excel, con la línea vacía del final', () => {
    expect(leerPegado('1290\r\n990\r\n')).toEqual([['1290'], ['990']])
    expect(leerPegado('a\tb\nc\td')).toEqual([['a', 'b'], ['c', 'd']])
  })
})

describe('el bloque elegido', () => {
  it('es el mismo arrastrando hacia arriba o hacia abajo', () => {
    const bloque = bloqueEntre({ fila: 4, columna: 2 }, { fila: 1, columna: 3 })
    expect(bloque).toEqual({ desde: { fila: 1, columna: 2 }, hasta: { fila: 4, columna: 3 } })
    expect(estaEnElBloque(bloque, 2, 3)).toBe(true)
    expect(estaEnElBloque(bloque, 0, 2)).toBe(false)
  })
})

describe('filasQueCaben', () => {
  it('las que caben, entre 8 y 25', () => {
    expect(filasQueCaben({ alto: 900, ocupado: 400, fila: 36 })).toBe(13)
    expect(filasQueCaben({ alto: 600, ocupado: 400, fila: 36 })).toBe(8)
    expect(filasQueCaben({ alto: 2000, ocupado: 400, fila: 36 })).toBe(25)
  })
})
