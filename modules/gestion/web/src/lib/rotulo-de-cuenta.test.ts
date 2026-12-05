import { describe, expect, it } from 'vitest'
import { rotuloDeCuenta } from './rotulo-de-cuenta'
import { clp } from './format'

describe('El nombre de la cuenta en el selector', () => {
  it('con el saldo al lado, cuando llegó', () => {
    expect(rotuloDeCuenta({ nombre: 'Caja', saldo: 50000 })).toBe(`Caja (${clp(50000)})`)
  })

  /**
   * El que entra a Compras solo con Gastos recibe la lista sin la plata. El
   * selector del pago armaba "Caja ($NaN)" con eso.
   */
  it('sin el saldo, el nombre solo', () => {
    expect(rotuloDeCuenta({ nombre: 'Banco' })).toBe('Banco')
    expect(rotuloDeCuenta({ nombre: 'Banco', saldo: null })).toBe('Banco')
  })

  it('un saldo en cero se muestra: es un dato, no una ausencia', () => {
    expect(rotuloDeCuenta({ nombre: 'Caja', saldo: 0 })).toBe(`Caja (${clp(0)})`)
  })
})
