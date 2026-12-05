import { describe, expect, it } from 'vitest'
import { detalleDelPagoDeLaVenta, referenciaDelEncargo } from './ticket-de-venta'

describe('la copia dice con qué tarjeta se pagó, como el original', () => {
  it('con la tarjeta de la máquina, el mismo texto del papel original', () => {
    expect(
      detalleDelPagoDeLaVenta({
        medioPago: 'debito',
        tarjeta: { marca: 'visa', ultimos4: '4242', autorizacion: '123456' },
      }),
    ).toBe('Débito · Visa terminada en 4242 · Autorización 123456')
  })

  it('sin máquina no hay detalle: el papel dice el medio', () => {
    expect(detalleDelPagoDeLaVenta({ medioPago: 'efectivo', tarjeta: null })).toBeNull()
    expect(detalleDelPagoDeLaVenta({ medioPago: 'debito' })).toBeNull()
  })
})

describe('el papel del encargo que se retira', () => {
  it('dice lo que ya abonó y lo que paga hoy: la boleta va por el total', () => {
    expect(referenciaDelEncargo({ senia: 10000, saldo: 25000 })).toBe('Encargo: abonó $10.000 · paga ahora $25.000')
  })

  it('sin abono no hace falta aclarar nada', () => {
    expect(referenciaDelEncargo({ senia: 0, saldo: 35000 })).toBeNull()
  })
})
