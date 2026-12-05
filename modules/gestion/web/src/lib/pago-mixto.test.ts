import { describe, expect, it } from 'vitest'
import {
  efectivoDelPago,
  lasPartesSuman,
  loQueFalta,
  pagoEnPartes,
  repartirDeNuevo,
  textoDelPagoEnPartes,
  totalParaRepartir,
} from './pago-mixto'

describe('paga con dos', () => {
  it('cinco mil en efectivo y el resto con débito: cada uno a su caja', () => {
    expect(
      pagoEnPartes(
        [
          { monto: '5000', medioPago: 'efectivo' },
          { monto: '7000', medioPago: 'debito' },
        ],
        12000,
      ),
    ).toEqual({
      ok: true,
      cobros: [
        { medioPago: 'efectivo', monto: 5000 },
        { medioPago: 'debito', monto: 7000 },
      ],
    })
  })

  it('las partes tienen que sumar exacto el total', () => {
    expect(pagoEnPartes([{ monto: '5000', medioPago: 'efectivo' }, { monto: '6000', medioPago: 'debito' }], 12000)).toEqual({
      ok: false,
      motivo: 'Faltan $1.000 para llegar al total.',
    })
    expect(pagoEnPartes([{ monto: '5000', medioPago: 'efectivo' }, { monto: '8000', medioPago: 'debito' }], 12000)).toEqual({
      ok: false,
      motivo: 'Las partes suman $1.000 más que el total.',
    })
    expect(pagoEnPartes([{ monto: '12000', medioPago: 'efectivo' }, { monto: '', medioPago: 'debito' }], 12000).ok).toBe(false)
  })

  it('la segunda parte se completa con lo que falta', () => {
    expect(loQueFalta('5000', 12000)).toBe('7000')
    expect(loQueFalta('13000', 12000)).toBe('')
  })

  it('el papel dice cuánto con cada medio', () => {
    expect(
      textoDelPagoEnPartes([
        { medioPago: 'efectivo', monto: 5000 },
        { medioPago: 'debito', monto: 7000 },
      ]),
    ).toBe('Efectivo $5.000 · Débito $7.000')
  })
})

describe('la parte en efectivo de paga con dos', () => {
  const cobros = [
    { medioPago: 'debito' as const, monto: 10000 },
    { medioPago: 'efectivo' as const, monto: 2347 },
  ]

  it('se redondea a $10, como cuando paga todo en efectivo', () => {
    expect(efectivoDelPago(cobros, null)).toEqual({ exacto: 2347, aCobrar: 2350, redondeo: 3, vuelto: null })
    // El empate (termina en 5) va a favor del cliente.
    expect(efectivoDelPago([{ medioPago: 'efectivo', monto: 2345 }, cobros[0]], null)?.aCobrar).toBe(2340)
  })

  it('da vuelto sobre lo redondeado', () => {
    expect(efectivoDelPago(cobros, 5000)?.vuelto).toBe(2650)
    // No alcanza: sin vuelto.
    expect(efectivoDelPago(cobros, 2000)?.vuelto).toBeNull()
  })

  it('sin parte en efectivo no hay nada que redondear', () => {
    expect(efectivoDelPago([{ medioPago: 'debito', monto: 5000 }, { medioPago: 'credito', monto: 7347 }], 10000)).toBeNull()
  })

  it('el papel dice lo que se pagó en monedas y el vuelto', () => {
    expect(textoDelPagoEnPartes(cobros, 5000)).toBe('Débito $10.000 · Efectivo $2.350 (redondeo +$3) · Paga con $5.000 · Vuelto $2.650')
    // Sin redondeo ni con cuánto paga, como antes.
    expect(textoDelPagoEnPartes([{ medioPago: 'efectivo', monto: 5000 }, { medioPago: 'debito', monto: 7000 }])).toBe(
      'Efectivo $5.000 · Débito $7.000',
    )
  })
})

describe('paga con dos cuando las promociones cambian el total (24-10-2026)', () => {
  const partes = [
    { monto: '5000', medioPago: 'efectivo' as const },
    { monto: '7000', medioPago: 'debito' as const },
  ]

  it('mientras la cuenta no cambia, se reparte el total del servidor', () => {
    expect(totalParaRepartir(12000, { pantalla: 12000, servidor: 11000 })).toBe(11000)
    // La cuenta cambió: vuelve a mandar la pantalla.
    expect(totalParaRepartir(13500, { pantalla: 12000, servidor: 11000 })).toBe(12000 + 1500)
    expect(totalParaRepartir(12000, null)).toBe(12000)
  })

  it('las partes de antes ya no cuadran con el total nuevo, y no se cobran', () => {
    const r = pagoEnPartes(partes, 11000)
    expect(r.ok).toBe(false)
    expect(lasPartesSuman([{ monto: 5000 }, { monto: 7000 }], 11000)).toBe(false)
  })

  it('se vuelven a pedir: mismos medios, el total nuevo entero en la última', () => {
    const nuevas = repartirDeNuevo(partes, 11000)
    expect(nuevas).toEqual([
      { monto: '', medioPago: 'efectivo' },
      { monto: '11000', medioPago: 'debito' },
    ])
    // Y con la primera escrita, la segunda queda en lo que falta del total nuevo.
    expect(loQueFalta('5000', 11000)).toBe('6000')
    expect(pagoEnPartes([{ ...nuevas[0], monto: '5000' }, { ...nuevas[1], monto: '6000' }], 11000).ok).toBe(true)
  })
})
