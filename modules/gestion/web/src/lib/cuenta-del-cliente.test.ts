import { describe, expect, it } from 'vitest'
import type { Cliente } from '../api/clientes'
import {
  clientesParaVerCuenta,
  confirmacionDeAnulacion,
  enlaceDeWhatsapp,
  esPagoDeFiado,
  pagosAnulados,
  sePuedeAnularElPago,
  estadoDeCuentaEnTexto,
  lecturaDelMovimiento,
} from './cuenta-del-cliente'

/** Revisión del front del 15-09: "Fiado no reemplaza el cuaderno". */
describe('la cuenta del cliente, como el cuaderno', () => {
  it('un pago y una deuda perdonada no se leen igual', () => {
    const pago = lecturaDelMovimiento({ tipo: 'abono', origen: 'ajuste', referenciaId: 'fiado:k1' })
    const perdon = lecturaDelMovimiento({ tipo: 'abono', origen: 'ajuste', referenciaId: 'rebaja:k2' })
    expect(pago).toBe('Pagó')
    expect(perdon).toContain('no entró a la caja')
    expect(perdon).not.toBe(pago)
  })

  it('la deuda que venía del cuaderno se lee como tal, no como un pago', () => {
    expect(lecturaDelMovimiento({ tipo: 'cargo', origen: 'ajuste', referenciaId: 'x' })).toBe(
      'Deuda de antes (del cuaderno)',
    )
    expect(lecturaDelMovimiento({ tipo: 'cargo', origen: 'venta', referenciaId: 'v' })).toBe('Se llevó mercadería')
  })

  it('el que ya saldó sigue en la lista para ver su historial; el Consumidor Final no', () => {
    const c = (nombre: string, extra: Partial<Cliente> = {}) =>
      ({ id: nombre, nombre, esConsumidorFinal: false, activo: true, ...extra }) as Cliente
    const lista = clientesParaVerCuenta([
      c('Rosa'),
      c('Consumidor Final', { esConsumidorFinal: true }),
      c('Ana'),
      c('Dado de baja', { activo: false }),
    ])
    expect(lista.map((x) => x.nombre)).toEqual(['Ana', 'Rosa'])
  })

  it('el estado de cuenta dice qué se llevó, qué pagó y cuánto debe', () => {
    const texto = estadoDeCuentaEnTexto({
      negocio: 'Minimarket Claudio',
      cliente: 'Rosa',
      saldoDeudor: 3000,
      hoy: '22-09-2026',
      movimientos: [
        { tipo: 'abono', monto: 2000, origen: 'ajuste', referenciaId: 'fiado:1', fecha: '2026-09-10T15:00:00Z' },
        { tipo: 'cargo', monto: 5000, origen: 'venta', referenciaId: 'v', fecha: '2026-09-05T15:00:00Z' },
      ],
    })
    expect(texto).toContain('Minimarket Claudio: estado de cuenta')
    expect(texto).toContain('Cliente: Rosa')
    // En orden, del más viejo al más nuevo.
    expect(texto.indexOf('Se llevó mercadería')).toBeLessThan(texto.indexOf('Pagó'))
    expect(texto).toContain('+$5.000')
    expect(texto).toContain('-$2.000')
    expect(texto.trim().endsWith('Debe: $3.000')).toBe(true)
  })

  it('el que saldó recibe que está al día', () => {
    const texto = estadoDeCuentaEnTexto({ negocio: '', cliente: 'Ana', saldoDeudor: 0, hoy: 'hoy', movimientos: [] })
    expect(texto).toContain('Está al día')
  })

  it('WhatsApp abre la conversación del cliente si tiene celular', () => {
    expect(enlaceDeWhatsapp('9 8765 4321', 'hola')).toBe('https://wa.me/56987654321?text=hola')
    expect(enlaceDeWhatsapp('+56 9 8765 4321', 'a b')).toBe('https://wa.me/56987654321?text=a%20b')
    expect(enlaceDeWhatsapp(null, 'hola')).toBe('https://wa.me/?text=hola')
  })
})

/** Auditoría del 03-11, U04: un pago de fiado mal anotado no se podía deshacer. */
describe('anular un pago de fiado', () => {
  const pago = { tipo: 'abono', monto: 217_505_000, origen: 'ajuste', referenciaId: 'fiado:k1', fecha: '2026-11-03T15:00:00Z' }
  const rebaja = { tipo: 'abono', monto: 1_000, origen: 'ajuste', referenciaId: 'rebaja:k2', fecha: '2026-11-02T15:00:00Z' }
  const anulacion = { tipo: 'cargo', monto: 217_505_000, origen: 'anulacion', referenciaId: 'fiado:k1:anulacion', fecha: '2026-11-03T16:00:00Z' }

  it('los pagos anotados en Fiado llevan el botón; un cobro de Vender o una venta, no', () => {
    expect(esPagoDeFiado(pago)).toBe(true)
    expect(esPagoDeFiado(rebaja)).toBe(true)
    expect(esPagoDeFiado({ tipo: 'abono', referenciaId: 'cobro-123' })).toBe(false)
    expect(esPagoDeFiado({ tipo: 'cargo', referenciaId: 'venta-1' })).toBe(false)
  })

  it('el pago ya anulado se reconoce y pierde el botón', () => {
    const anulados = pagosAnulados([pago, rebaja, anulacion])
    expect([...anulados]).toEqual(['fiado:k1'])
    expect(sePuedeAnularElPago(pago, anulados)).toBe(false)
    expect(sePuedeAnularElPago(rebaja, anulados)).toBe(true)
  })

  it('la línea de la anulación dice "Pago anulado", no "Se anuló" como una venta', () => {
    expect(lecturaDelMovimiento(anulacion)).toBe('Pago anulado')
    expect(lecturaDelMovimiento({ tipo: 'cargo', origen: 'anulacion', referenciaId: 'rebaja:k2:anulacion' })).toBe(
      'Pago anulado',
    )
  })

  it('la anulación de una VENTA tiene el mismo origen y no es un pago anulado', () => {
    const deVenta = { tipo: 'abono', origen: 'anulacion', referenciaId: 'venta-77' }
    expect(lecturaDelMovimiento(deVenta)).toBe('Se anuló')
    expect(lecturaDelMovimiento({ tipo: 'cargo', origen: 'anulacion', referenciaId: 'venta-77:anulacion' })).toBe('Se anuló')
    expect(pagosAnulados([deVenta]).size).toBe(0)
  })

  it('se confirma con el monto y el día', () => {
    expect(confirmacionDeAnulacion(pago, new Date('2026-11-03T20:00:00Z'))).toBe(
      'Anular el pago de $217.505.000 del 03-11. Vuelve a la deuda y, si entró a la caja, sale de la caja.',
    )
  })
})
