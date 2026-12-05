import { describe, expect, it } from 'vitest'
import type { EnvioEnDuda } from '../api/boletas'
import { cuandoSalio, envioDeLaVenta, numeroDeSeguimiento, queLleva } from './envio-en-duda'

const envio = (documentos: EnvioEnDuda['documentos']): EnvioEnDuda => ({
  sobreId: 's1',
  tipoSobre: 'boleta',
  enviadoEn: '2026-10-19T17:05:00.000Z',
  cantidadDocumentos: documentos.length,
  documentos,
})

describe('el envío al SII que quedó sin respuesta', () => {
  it('dice cuándo salió, en la hora de Chile', () => {
    expect(cuandoSalio('2026-10-19T17:05:00.000Z')).toBe('19-10-2026 a las 14:05')
  })

  it('dice qué lleva, con los folios para buscarlo en el SII', () => {
    expect(
      queLleva(envio([
        { tipoDte: 39, folio: 122, ventaId: 'v3' },
        { tipoDte: 39, folio: 120, ventaId: 'v1' },
        { tipoDte: 39, folio: 121, ventaId: 'v2' },
      ])),
    ).toBe('3 boletas (folios 120, 121 y 122)')
    expect(queLleva(envio([{ tipoDte: 33, folio: 45, ventaId: 'v' }]))).toBe('1 factura (folio 45)')
  })

  it('encuentra el envío de una venta', () => {
    const e = envio([{ tipoDte: 39, folio: 1, ventaId: 'venta-1' }])
    expect(envioDeLaVenta([e], 'venta-1')).toBe(e)
    expect(envioDeLaVenta([e], 'otra')).toBeNull()
  })

  it('el número de seguimiento se acepta con espacios o puntos, y solo con dígitos', () => {
    expect(numeroDeSeguimiento(' 0123.456 789 ')).toBe('0123456789')
    expect(numeroDeSeguimiento('abc')).toBeNull()
    expect(numeroDeSeguimiento('')).toBeNull()
  })
})
