import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { FacturaRecibida } from '../api/facturas-recibidas'

vi.mock('../api/facturas-recibidas', () => ({
  facturasRecibidasApi: { listar: () => Promise.resolve([]), aceptar: vi.fn(), reclamar: vi.fn() },
}))

const factura: FacturaRecibida = {
  id: 'r1',
  tipoDte: 33,
  folio: 1234,
  rutEmisor: '76.123.456-7',
  razonSocialEmisor: 'Distribuidora del Sur SpA',
  montoTotal: 119000,
  fechaEmision: '2026-12-01',
  recibidoEn: '2026-12-01T15:00:00.000Z',
  estadoRecepcion: 0,
  decision: 'pendiente',
  motivo: null,
  decididoEn: null,
  plazoParaReclamar: '2026-12-09T15:00:00.000Z',
}

/** UNA FACTURA QUE LLEGÓ POR EL SII, DIBUJADA (F5.6). */
describe('Una factura que llegó por el SII', () => {
  const dibujar = async (f: FacturaRecibida, ahora: Date) => {
    const { FilaDeFacturaRecibida } = await import('./FacturasRecibidasDelSii')
    return renderToStaticMarkup(
      createElement(FilaDeFacturaRecibida, { factura: f, ocupado: false, onAceptar: () => {}, onReclamar: () => {}, ahora }),
    )
  }

  it('pendiente: quién, qué, cuánto, hasta cuándo se reclama, y Aceptar y Reclamar', async () => {
    const html = await dibujar(factura, new Date('2026-12-02T12:00:00.000Z'))
    expect(html).toContain('Distribuidora del Sur SpA')
    expect(html).toContain('Factura N° 1234')
    expect(html).toContain('$119.000')
    expect(html).toContain('Puedes reclamar hasta el')
    expect(html).toContain('>Aceptar</button>')
    expect(html).toContain('>Reclamar</button>')
    expect(html).not.toContain('text-alerta')
  })

  it('a menos de dos días del plazo, el plazo va en color de aviso', async () => {
    const html = await dibujar(factura, new Date('2026-12-08T16:00:00.000Z'))
    expect(html).toMatch(/text-alerta[^>]*>Puedes reclamar hasta el/)
  })

  it('reclamada: dice cuándo y por qué, sin botones', async () => {
    const html = await dibujar(
      { ...factura, decision: 'reclamado', decididoEn: '2026-12-03T12:00:00.000Z', motivo: 'Precio distinto' },
      new Date('2026-12-03T13:00:00.000Z'),
    )
    expect(html).toContain('Reclamada el')
    expect(html).toContain('Precio distinto')
    expect(html).not.toContain('>Aceptar</button>')
  })
})
