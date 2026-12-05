import { describe, expect, it } from 'vitest'
import {
  antiguedadDeLaDeuda,
  buscarDeudores,
  diasSinPagar,
  diasSinPagarEnPalabras,
  nombreDelDeudor,
  ordenarDeudores,
  queMostrarEnFiado,
} from './deudores'

describe('la lista de deudores', () => {
  const hoy = new Date(2026, 9, 19, 12)

  it('dice desde cuándo debe y el último pago', () => {
    expect(
      antiguedadDeLaDeuda(
        { saldoDeudor: 8000, debeDesde: new Date(2026, 6, 21, 15).toISOString(), ultimoPago: { fecha: new Date(2026, 8, 2, 10).toISOString(), monto: 2000 } },
        hoy,
      ),
    ).toBe('Debe desde el 21-07 (hace 90 días) · último pago $2.000 el 02-09')
  })

  it('el que nunca pagó lo dice', () => {
    expect(antiguedadDeLaDeuda({ saldoDeudor: 3000, debeDesde: new Date(2026, 9, 18, 15).toISOString(), ultimoPago: null }, hoy)).toBe(
      'Debe desde el 18-10 (hace 1 día) · nunca ha pagado',
    )
  })

  it('con un servidor que todavía no lo manda, no sale nada', () => {
    expect(antiguedadDeLaDeuda({ saldoDeudor: 3000 }, hoy)).toBeNull()
  })

  it('el buscador encuentra sin tildes ni mayúsculas', () => {
    const lista = [{ clienteId: 'a' }, { clienteId: 'b' }]
    const nombres: Record<string, string> = { a: 'José Pérez', b: 'María Soto' }
    expect(buscarDeudores(lista, 'jose', (id) => nombres[id])).toEqual([{ clienteId: 'a' }])
    expect(buscarDeudores(lista, '  ', (id) => nombres[id])).toHaveLength(2)
  })
})

describe('cuántos días lleva sin pagar (24-10-2026)', () => {
  const hoy = new Date(2026, 9, 24, 10, 0)

  it('dice los días que manda el servidor, y nada si no debe', () => {
    expect(diasSinPagarEnPalabras({ saldoDeudor: 5000, diasSinPagar: 12 }, hoy)).toBe('Lleva 12 días sin pagar')
    expect(diasSinPagarEnPalabras({ saldoDeudor: 5000, diasSinPagar: 1 }, hoy)).toBe('Lleva 1 día sin pagar')
    expect(diasSinPagarEnPalabras({ saldoDeudor: -500, diasSinPagar: null }, hoy)).toBeNull()
  })

  it('con un servidor de antes, lo saca del último pago o de desde cuándo debe, el más nuevo', () => {
    const d = { saldoDeudor: 5000, debeDesde: new Date(2026, 7, 1).toISOString(), ultimoPago: { fecha: new Date(2026, 9, 14).toISOString(), monto: 1000 } }
    expect(diasSinPagar(d, hoy)).toBe(10)
  })

  it('se ordena por los días sin pagar, los de más días arriba, y los de saldo a favor al final', () => {
    const lista = [
      { clienteId: 'a', saldoDeudor: 9000, diasSinPagar: 3 },
      { clienteId: 'b', saldoDeudor: -200, diasSinPagar: null },
      { clienteId: 'c', saldoDeudor: 2000, diasSinPagar: 40 },
    ]
    expect(ordenarDeudores(lista, 'dias', hoy).map((d) => d.clienteId)).toEqual(['c', 'a', 'b'])
    expect(ordenarDeudores(lista, 'monto', hoy).map((d) => d.clienteId)).toEqual(['a', 'c', 'b'])
  })
})

/** Auditoría del 03-11, D03: mientras cargaba, todas las filas decían "Cliente". */
describe('la lista de Fiado no se dibuja sin los nombres', () => {
  const llego = { hay: true, error: null }
  const cargando = { hay: false, error: null }

  it('con las deudas y sin los clientes todavía, esqueleto y no filas', () => {
    expect(queMostrarEnFiado(llego, cargando)).toEqual({ que: 'esqueleto' })
    expect(queMostrarEnFiado(cargando, llego)).toEqual({ que: 'esqueleto' })
    expect(queMostrarEnFiado(llego, llego)).toEqual({ que: 'lista' })
  })

  it('si los clientes no llegan, se dice, en vez de filas sin nombre', () => {
    const v = queMostrarEnFiado(llego, { hay: false, error: 'No pudimos conectarnos.' })
    expect(v.que).toBe('error')
    expect(v.que === 'error' && v.mensaje).toContain('nombres de tus clientes')
    expect(queMostrarEnFiado({ hay: false, error: 'Se cayó' }, cargando)).toEqual({ que: 'error', mensaje: 'Se cayó' })
  })

  it('el que no está entre los clientes nunca sale como "Cliente"', () => {
    const nombres = new Map([['a', 'Rosa']])
    expect(nombreDelDeudor(nombres, 'a')).toBe('Rosa')
    expect(nombreDelDeudor(nombres, 'b')).not.toBe('Cliente')
  })
})
