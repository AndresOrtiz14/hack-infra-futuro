import { describe, expect, it } from 'vitest'
import { receptorDelPapel, renglonesDelReceptor } from './receptor-del-papel'

describe('el papel de la factura trae al cliente', () => {
  const ACME = { rut: '76123456-7', razonSocial: 'Acme SpA', giro: 'Ferretería', direccion: 'Calle 1', comuna: 'Concepción' }

  it('con los datos que congeló la venta: razón social, RUT, giro y dirección', () => {
    expect(renglonesDelReceptor(receptorDelPapel('factura', ACME))).toEqual([
      'Señor(es): Acme SpA',
      'RUT: 76.123.456-7',
      'Giro: Ferretería',
      'Dirección: Calle 1, Concepción',
    ])
  })

  it('con un servidor anterior, sale de la ficha del cliente', () => {
    const cliente = { rut: '76123456-7', razonSocial: 'Acme SpA', nombre: 'Acme', giro: 'Ferretería', direccionFiscal: 'Calle 1', comuna: 'Concepción' }
    expect(receptorDelPapel('factura', undefined, cliente)).toEqual(ACME)
  })

  it('la boleta y el comprobante interno no llevan cliente', () => {
    expect(receptorDelPapel('boleta', ACME)).toBeNull()
    expect(receptorDelPapel('ticket', ACME)).toBeNull()
    expect(renglonesDelReceptor(null)).toEqual([])
  })
})
