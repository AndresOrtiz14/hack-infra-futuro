import { describe, expect, it } from 'vitest'
import { cuentaDelCajon, esMovimientoAMano, vendidoPorMedio } from './caja'

const desde = '2026-10-30T11:02:00.000Z'
const mov = (id: string, delta: number | null, concepto: string, fecha = '2026-10-30T14:20:00.000Z') => ({
  id,
  delta,
  concepto,
  fecha,
  medioPago: null,
})

describe('la cuenta del cajón', () => {
  it('lo anotado a mano va uno por uno; las ventas y el redondeo, no', () => {
    expect(esMovimientoAMano('Retiro: a la caja fuerte')).toBe(true)
    expect(esMovimientoAMano('Puso plata: sencillo del banco')).toBe(true)
    expect(esMovimientoAMano('Gasto 9c1f')).toBe(true)
    expect(esMovimientoAMano('Depósito → Banco Estado')).toBe(true)
    expect(esMovimientoAMano('Cobro 331b1bc7')).toBe(false)
    expect(esMovimientoAMano('Redondeo en efectivo (Boleta 12)')).toBe(false)
    expect(esMovimientoAMano('Ajuste al abrir la caja: había menos plata que la anotada')).toBe(false)
  })

  it('AL ABRIR + VENTAS − LO QUE SACASTE = LO QUE DEBE HABER, siempre cuadrando con el servidor', () => {
    const r = cuentaDelCajon({
      saldoInicial: 80000,
      enCajon: 212450,
      desde,
      movimientos: [
        mov('c1', 182450, 'Cobro abc'),
        mov('r1', -50000, 'Retiro: a la caja fuerte'),
        mov('red', -4, 'Redondeo en efectivo (Boleta 12)'),
        // Lo de antes de abrir no es de este turno.
        mov('viejo', -9000, 'Retiro: de ayer', '2026-10-29T20:00:00.000Z'),
      ],
    })
    expect(r.alAbrir).toBe(80000)
    expect(r.aMano).toEqual([{ id: 'r1', signo: '-', titulo: 'Sacaste', detalle: expect.stringMatching(/ · a la caja fuerte$/), monto: 50000 }])
    // Por diferencia: lo que el servidor dice, menos lo que se abrió, más lo que se sacó.
    expect(r.ventasEnEfectivo).toBe(182450)
    expect(r.debeHaber).toBe(212450)
  })

  it('A CIEGAS no hay ventas ni total: solo lo anotado a mano', () => {
    const r = cuentaDelCajon({
      saldoInicial: 80000,
      enCajon: null,
      desde,
      movimientos: [mov('c1', null, 'Cobro abc'), mov('p1', 5000, 'Puso plata: sencillo')],
    })
    expect(r.ventasEnEfectivo).toBeNull()
    expect(r.debeHaber).toBeNull()
    expect(r.aMano).toEqual([{ id: 'p1', signo: '+', titulo: 'Pusiste', detalle: expect.stringMatching(/ · sencillo$/), monto: 5000 }])
  })
})

describe('lo vendido en el turno', () => {
  it('efectivo, débito, crédito y transferencia siempre; el resto solo si hubo; barras contra el mayor', () => {
    const filas = vendidoPorMedio([
      { medio: 'efectivo', monto: 150000 },
      { medio: 'debito', monto: 300000 },
      { medio: 'credito', monto: null },
      { medio: 'transferencia', monto: 0 },
      { medio: 'cheque', monto: 0 },
      { medio: 'fiado', monto: 30000 },
    ])
    expect(filas.map((f) => [f.nombre, f.monto, f.largo])).toEqual([
      ['Efectivo', 150000, 50],
      ['Débito', 300000, 100],
      ['Crédito', 0, 0],
      ['Transferencia', 0, 0],
      ['Fiado', 30000, 10],
    ])
  })
})
