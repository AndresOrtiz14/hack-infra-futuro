import { describe, expect, it } from 'vitest'
import { cobroAlEmitirAhora, seCobraAlEmitir } from './cobro-al-emitir-ahora'

const borrador = { id: 'v-1', clienteId: 'cf', formaPago: 'contado', totales: { total: 5540 } }
const ahora = '2026-09-22T15:00:00.000Z'

describe('emitir ahora desde Mis ventas', () => {
  it('EMITIR TAMBIÉN COBRA: el total exacto de la venta entra a la caja con el medio elegido', () => {
    expect(cobroAlEmitirAhora(borrador, 'debito', ahora)).toEqual({
      claveIdempotencia: 'emitir-ahora:v-1:cobro',
      clienteId: 'cf',
      fecha: ahora,
      medioPago: 'debito',
      imputaciones: [{ ventaId: 'v-1', monto: 5540, saldoPendiente: 5540 }],
    })
  })

  it('la clave es de la venta: un doble toque no la cobra dos veces', () => {
    const una = cobroAlEmitirAhora(borrador, 'efectivo', ahora)
    const otra = cobroAlEmitirAhora(borrador, 'efectivo', '2026-09-22T15:00:05.000Z')
    expect(una?.claveIdempotencia).toBe(otra?.claveIdempotencia)
  })

  it('el fiado no se cobra: la deuda ya quedó en la cuenta del cliente', () => {
    expect(seCobraAlEmitir({ ...borrador, formaPago: 'credito' })).toBe(false)
    expect(cobroAlEmitirAhora({ ...borrador, formaPago: 'credito' }, 'efectivo', ahora)).toBeNull()
  })

  it('lo que no cobra nada tampoco', () => {
    expect(cobroAlEmitirAhora({ ...borrador, formaPago: 'sin_costo' }, 'efectivo', ahora)).toBeNull()
    expect(cobroAlEmitirAhora({ ...borrador, totales: { total: 0 } }, 'efectivo', ahora)).toBeNull()
  })

  it('una venta vieja sin forma de pago se cobra como contado', () => {
    expect(seCobraAlEmitir({ id: 'v-2', clienteId: 'cf', totales: { total: 100 } })).toBe(true)
  })
})
