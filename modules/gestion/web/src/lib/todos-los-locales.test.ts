import { describe, expect, it } from 'vitest'
import { elPagoEntraACajaAlEmpezar, mensajeDeErrorDePago, subtituloDelStock } from './todos-los-locales'

describe('Stock en todos los locales', () => {
  it('dice que está sumando y cómo ver uno solo', () => {
    expect(subtituloDelStock(true)).toMatch(/Sumado de todos tus locales/)
    expect(subtituloDelStock(true)).toMatch(/Elige un local/)
  })

  it('parado en un local, el texto de siempre', () => {
    expect(subtituloDelStock(false)).toBe('Lo que tienes en el local, y cuánta plata hay parada ahí.')
  })
})

describe('el error de un pago de fiado dice qué hacer', () => {
  const delServidor = 'Configura a qué cuenta va el efectivo en Caja → Cuentas antes de cobrar por ese medio.'

  it('en todos los locales, manda a elegir un local y no a una pantalla que no existe', () => {
    const texto = mensajeDeErrorDePago(delServidor, true)
    expect(texto).toMatch(/elige arriba el local/)
    expect(texto).not.toMatch(/Caja → Cuentas/)
  })

  it('parado en un local, el mensaje del servidor se respeta', () => {
    expect(mensajeDeErrorDePago(delServidor, false)).toBe(delServidor)
    expect(mensajeDeErrorDePago('No se pudo registrar el pago', true)).toBe('No se pudo registrar el pago')
  })

  it('en todos los locales el pago arranca sin entrar a la caja', () => {
    expect(elPagoEntraACajaAlEmpezar(true)).toBe(false)
    expect(elPagoEntraACajaAlEmpezar(false)).toBe(true)
  })
})
