import { describe, expect, it } from 'vitest'
import { leerCobroSinVenta, type CobroSinVenta } from '../api/cobro-integrado'
import { QUE_HACER_CON_LA_BANDEJA, detalleDelCobroSinVenta, esPagoDeMas, resumenDeLaBandeja } from './cobros-sin-venta'

/*
 * LA BANDEJA DE COBROS SIN VENTA EN LA CAJA (Pagos #3): la máquina cobró y la
 * venta no quedó hecha. El aviso al dueño mandaba a la Caja, y ahí no había
 * nada que mirar.
 */

/** Lo que contesta `GET /pagos-pos/cobros/sin-venta`, tal cual. */
const crudo = (cambios: Record<string, unknown> = {}) => ({
  id: 'k1',
  estado: 'aprobado',
  monto: 12_990,
  terminal: { id: 'm1', nombre: 'Caja 1' },
  motivo: null,
  dondeCancelar: null,
  tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
  autorizacion: '123456',
  venta: { id: 'v1', estado: 'anulada', tipoDocumento: 'boleta', folio: null },
  motivoSinVenta: 'La venta se anuló mientras el cliente pagaba en la máquina.',
  ventaId: 'v1',
  creado: '2026-11-28T13:10:00.000Z',
  vence: '2026-11-28T13:13:00.000Z',
  sinVentaDesde: '2026-11-28T13:15:00.000Z',
  ...cambios,
})

const cobro = (cambios: Record<string, unknown> = {}): CobroSinVenta => leerCobroSinVenta(crudo(cambios)) as CobroSinVenta

describe('Los cobros sin venta en la Caja', () => {
  it('lee la bandeja con su motivo y desde cuándo', () => {
    expect(cobro()).toMatchObject({
      id: 'k1',
      estado: 'aprobado',
      monto: 12_990,
      motivoSinVenta: 'La venta se anuló mientras el cliente pagaba en la máquina.',
      sinVentaDesde: '2026-11-28T13:15:00.000Z',
    })
    expect(leerCobroSinVenta({ id: 'k2' })).toBeNull()
  })

  it('sin cobros no hay nada que mostrar; con cobros, cuántos y cuánto', () => {
    expect(resumenDeLaBandeja([])).toBeNull()
    expect(resumenDeLaBandeja([cobro()])?.titulo).toBe('La máquina cobró $12.990 y la venta no quedó hecha')
    expect(resumenDeLaBandeja([cobro(), cobro({ id: 'k2', monto: 2_000 })])).toEqual({
      titulo: 'La máquina cobró 2 veces sin que la venta quedara hecha ($14.990)',
      total: 14_990,
    })
  })

  it('cada cobro dice con qué se pagó, por qué no quedó la venta y qué venta era', () => {
    const detalle = detalleDelCobroSinVenta(cobro())
    expect(detalle.linea).toBe('$12.990 · Caja 1 · Visa terminada en 4242 · autorización 123456')
    expect(detalle.motivo).toBe('La venta se anuló mientras el cliente pagaba en la máquina.')
    expect(detalle.venta).toBe('Boleta: anulada')
    expect(detalle.desde).toMatch(/^Desde el 28-11-2026 /)
  })

  it('el cobro cancelado que el cliente igual pagó se muestra como pago de más, para devolverlo', () => {
    const deMas = cobro({ estado: 'cancelado', motivoSinVenta: null, venta: { id: 'v1', estado: 'emitida', tipoDocumento: 'boleta', folio: 41 } })
    expect(esPagoDeMas(deMas)).toBe(true)
    expect(detalleDelCobroSinVenta(deMas).motivo).toContain('devuélvele este pago')
    expect(detalleDelCobroSinVenta(deMas).venta).toBe('Boleta N° 41: emitida')
  })

  it('lo que dice la pantalla habla de dinero, sin voseo', () => {
    expect(QUE_HACER_CON_LA_BANDEJA).toContain('dinero')
    expect(QUE_HACER_CON_LA_BANDEJA).not.toMatch(/plata|devolvé|emití\b/)
  })
})
