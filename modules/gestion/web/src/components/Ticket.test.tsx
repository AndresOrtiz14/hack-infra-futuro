import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// El ticket se monta en un portal al body; para dibujarlo en la prueba basta
// con devolver lo que iría adentro.
vi.mock('react-dom', async (original) => ({
  ...(await original<typeof import('react-dom')>()),
  createPortal: (contenido: unknown) => contenido,
}))

// `document.body` se lee al llamar al portal; en la prueba no hay navegador.
vi.stubGlobal('document', { body: {} })

const { Ticket } = await import('./Ticket')
type Datos = Parameters<typeof Ticket>[0]['datos']

const boleta: NonNullable<Datos> = {
  negocio: 'Minimarket Don Claudio',
  emisor: null,
  tipoDocumento: 'ticket',
  correlativo: 42,
  folio: null,
  fecha: '2026-10-19T15:00:00.000Z',
  lineas: [{ descripcion: 'Pan amasado', cantidad: 1, precioUnitario: 1234, total: 1234 }],
  neto: 1037,
  exento: 0,
  iva: 197,
  total: 1234,
  medioPago: 'efectivo',
  paga: 2000,
}

const dibujar = (datos: Datos) => renderToStaticMarkup(createElement(Ticket, { datos }))

describe('el papel del mostrador', () => {
  it('la reimpresión dice COPIA, el original no', () => {
    expect(dibujar({ ...boleta, copia: true })).toContain('COPIA')
    expect(dibujar(boleta)).not.toContain('COPIA')
  })

  it('en efectivo lleva el redondeo, y total, pago y vuelto cuadran a la vista', () => {
    const papel = dibujar(boleta)
    expect(papel).toContain('Redondeo')
    expect(papel).toContain('-$4')
    expect(papel).toContain('$1.230')
    expect(papel).toContain('$770')
  })

  it('con el detalle de la tarjeta, dice con cuál se pagó', () => {
    const papel = dibujar({ ...boleta, medioPago: 'debito', paga: null, detalleDelPago: 'Débito · Visa terminada en 4242' })
    expect(papel).toContain('Visa terminada en 4242')
    expect(papel).not.toContain('Redondeo')
  })
})
