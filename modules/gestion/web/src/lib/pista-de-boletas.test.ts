import { describe, expect, it } from 'vitest'
import { pistaParaEmitirBoletas, QUEDA_ANOTADA_IGUAL } from './pista-de-boletas'

describe('la pista para encender las boletas', () => {
  it('a quien puede entrar a Configuración le dice dónde está', () => {
    expect(pistaParaEmitirBoletas(true)).toContain('Configuración, pestaña SII')
  })

  it('AL CAJERO NO LO MANDA A UNA PANTALLA QUE NO PUEDE ABRIR: le dice a quién avisarle', () => {
    expect(pistaParaEmitirBoletas(false)).toContain('pídele a un administrador')
    expect(pistaParaEmitirBoletas(false)).not.toContain('Configuración')
  })

  it('y lo que se ve siempre dice que la venta igual queda registrada', () => {
    expect(QUEDA_ANOTADA_IGUAL).toContain('comprobante interno')
  })
})
