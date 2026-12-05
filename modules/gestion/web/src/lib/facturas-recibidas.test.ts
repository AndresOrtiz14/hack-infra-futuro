import { describe, expect, it } from 'vitest'
import type { FacturaRecibida } from '../api/facturas-recibidas'
import {
  contarPorDecidir,
  facturasALaVista,
  loQueSeDecidio,
  motivoDelReclamo,
  plazoPorVencer,
  proveedorDeLaFactura,
  queDocumentoEs,
} from './facturas-recibidas'
import codigoDeCompras from '../pages/Compras.tsx?raw'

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

/**
 * LAS FACTURAS QUE LLEGAN POR EL SII (F5.6 del ciclo fiscal, 03-12-2026). Antes
 * se aceptaban solas; ahora las decide el administrador.
 */
describe('Las facturas que te llegaron por el SII', () => {
  it('dice qué documento es y de quién, por nombre o por RUT', () => {
    expect(queDocumentoEs(factura)).toBe('Factura N° 1234')
    expect(queDocumentoEs({ tipoDte: 61, folio: 8 })).toBe('Nota de crédito N° 8')
    expect(proveedorDeLaFactura(factura)).toBe('Distribuidora del Sur SpA')
    expect(proveedorDeLaFactura({ ...factura, razonSocialEmisor: null })).toBe('76.123.456-7')
  })

  it('el plazo para reclamar va en color de aviso cuando faltan menos de dos días', () => {
    expect(plazoPorVencer(factura.plazoParaReclamar, new Date('2026-12-08T16:00:00.000Z'))).toBe(true)
    expect(plazoPorVencer(factura.plazoParaReclamar, new Date('2026-12-05T15:00:00.000Z'))).toBe(false)
  })

  it('el motivo del reclamo es obligatorio, de 3 a 200 letras', () => {
    expect(motivoDelReclamo('  no ')).toBeNull()
    expect(motivoDelReclamo('x'.repeat(201))).toBeNull()
    expect(motivoDelReclamo('  Llegó la mitad  ')).toBe('Llegó la mitad')
  })

  it('lo decidido se lee en "Todas"', () => {
    const f = (iso: string) => iso.slice(0, 10)
    expect(loQueSeDecidio(factura, f)).toBeNull()
    expect(loQueSeDecidio({ ...factura, decision: 'aceptado', decididoEn: '2026-12-02T10:00:00Z' }, f)).toBe('Aceptada el 2026-12-02')
    expect(
      loQueSeDecidio({ ...factura, decision: 'reclamado', decididoEn: '2026-12-02T10:00:00Z', motivo: 'Precio distinto' }, f),
    ).toBe('Reclamada el 2026-12-02: Precio distinto')
  })

  it('"Por decidir" muestra solo las pendientes; "Todas", todas', () => {
    const lista = [factura, { ...factura, id: 'r2', decision: 'aceptado' as const }]
    expect(facturasALaVista(lista, false).map((x) => x.id)).toEqual(['r1'])
    expect(facturasALaVista(lista, true)).toHaveLength(2)
    expect(contarPorDecidir(lista)).toBe(1)
  })

  it('va en Compras, junto a la casilla de facturas', () => {
    expect(codigoDeCompras).toContain('<FacturasRecibidasDelSii />')
  })
})
