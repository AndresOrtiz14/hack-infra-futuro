import { describe, expect, it } from 'vitest'
import { comoSeAnula, conceptoDelMovimiento, estadoDelRetiro, preguntaAntesDeAnular, textoDelBotonDeAnotar } from './caja-simple'

describe('anular un "Sacó plata" mal anotado', () => {
  const retiro = { delta: -50000, referenciaId: 'retiro:r-1', concepto: 'Retiro: pan', medioPago: 'efectivo' }
  const reversa = { delta: 50000, referenciaId: 'anula-retiro:r-1', concepto: 'Retiro anulado: pan', medioPago: 'efectivo' }
  const venta = { delta: 3000, referenciaId: 'cobro-1', concepto: 'Cobro abc', medioPago: 'efectivo' }

  it('a un retiro del turno se le ofrece anular', () => {
    expect(estadoDelRetiro(retiro, [retiro, venta])).toBe('anulable')
  })

  it('con su reversa al lado ya está anulado, y no se ofrece dos veces', () => {
    expect(estadoDelRetiro(retiro, [reversa, retiro])).toBe('anulado')
  })

  it('una venta, un ajuste o la propia reversa no son retiros', () => {
    expect(estadoDelRetiro(venta, [venta])).toBe('no-es-retiro')
    expect(estadoDelRetiro(reversa, [reversa, retiro])).toBe('no-es-retiro')
    expect(estadoDelRetiro({ delta: -1000, referenciaId: null }, [])).toBe('no-es-retiro')
  })

  it('la reversa se lee como lo que es', () => {
    expect(conceptoDelMovimiento(reversa)).toBe('"Sacó plata" anulado: pan')
  })

  it('antes de anular se pregunta con el monto escrito como plata', () => {
    expect(preguntaAntesDeAnular(retiro)).toMatch(/^¿Anular "Sacó plata: pan" por \$50\.000\?/)
  })
})

describe('el botón de anotar repite el monto', () => {
  it('con formato de plata, para ver el cero de más antes de apretar', () => {
    expect(textoDelBotonDeAnotar(50000, false)).toBe('Anotar $50.000')
  })

  it('sin monto dice solo Anotar, y mientras guarda, Anotando', () => {
    expect(textoDelBotonDeAnotar(null, false)).toBe('Anotar')
    expect(textoDelBotonDeAnotar(0, false)).toBe('Anotar')
    expect(textoDelBotonDeAnotar(5000, true)).toBe('Anotando')
  })
})

describe('anular un "poner o sacar plata" con motivo', () => {
  const sacada = { id: 'm1', delta: -5000, concepto: 'Sacó plata: comisión', referenciaId: 'ajuste-manual:k1', medioPago: 'efectivo' }
  const puesta = { id: 'm2', delta: 3000, concepto: 'Puso plata: sencillo', referenciaId: 'ajuste-manual:k2', medioPago: 'efectivo' }
  const reversa = { id: 'm3', delta: 5000, concepto: 'Anulado: Sacó plata: comisión', referenciaId: 'anula-ajuste-manual:k1', medioPago: 'efectivo' }

  it('los dos sentidos se ofrecen para anular, y por la ruta del ajuste', () => {
    expect(estadoDelRetiro(sacada, [sacada])).toBe('anulable')
    expect(estadoDelRetiro(puesta, [puesta])).toBe('anulable')
    expect(comoSeAnula(sacada)).toBe('ajuste')
    expect(comoSeAnula({ delta: -100, referenciaId: 'retiro:x' })).toBe('retiro')
  })

  it('con su reversa a la vista queda anulado, y la reversa no se vuelve a anular', () => {
    expect(estadoDelRetiro(sacada, [reversa, sacada])).toBe('anulado')
    expect(estadoDelRetiro(reversa, [reversa, sacada])).toBe('no-es-retiro')
  })

  it('anular lo que se puso dice que deja de contarse', () => {
    expect(preguntaAntesDeAnular(puesta)).toMatch(/deja de contarse/)
  })
})
