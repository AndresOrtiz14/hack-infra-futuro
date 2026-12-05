import { describe, expect, it } from 'vitest'
import { avisoDeDatosDeFactura, faltaParaFacturar } from './datos-de-factura'

const completo = {
  rut: '76.123.456-7',
  razonSocial: 'Comercial Los Aromos SpA',
  giro: 'Venta al por mayor',
  direccionFiscal: 'Los Aromos 123',
  comuna: 'Concepción',
}

describe('faltaParaFacturar', () => {
  it('un cliente con todo está listo', () => {
    expect(faltaParaFacturar(completo)).toEqual([])
  })

  it('con RUT y razón social pero sin giro, dirección ni comuna, dice exactamente eso', () => {
    expect(faltaParaFacturar({ ...completo, giro: null, direccionFiscal: '  ', comuna: null })).toEqual([
      'giro',
      'dirección',
      'comuna',
    ])
  })

  it('sin RUT ni razón social también lo dice', () => {
    expect(faltaParaFacturar({ ...completo, rut: null, razonSocial: '' })).toEqual(['RUT', 'razón social'])
  })
})

describe('avisoDeDatosDeFactura', () => {
  it('nombra lo que falta en una frase', () => {
    expect(
      avisoDeDatosDeFactura('Los Aromos', { ...completo, giro: null, direccionFiscal: null, comuna: null }, 'Clientes'),
    ).toBe('Para facturarle a Los Aromos falta giro, dirección y comuna. Complétalo en Clientes.')
    expect(avisoDeDatosDeFactura('Los Aromos', { ...completo, comuna: null }, 'Clientes')).toBe(
      'Para facturarle a Los Aromos falta comuna. Complétalo en Clientes.',
    )
  })

  it('sin nada que falte no hay aviso', () => {
    expect(avisoDeDatosDeFactura('Los Aromos', completo, 'Clientes')).toBeNull()
  })
})
