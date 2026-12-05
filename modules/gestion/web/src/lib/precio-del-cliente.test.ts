import { describe, expect, it } from 'vitest'
import {
  precioAlCambiarDeCantidad,
  precioAlCambiarDeCliente,
  precioParaElCliente,
  preciosEspeciales,
  SIN_PRECIOS_ESPECIALES,
} from './precio-del-cliente'

const leche = { id: 'leche', precio: 1150 }
const fideos = { id: 'fideos', precio: 990, escalonesDePrecio: [{ desde: 10, precio: 900 }] }
const deJuan = preciosEspeciales([{ productoId: 'leche', precio: 1000 }])

describe('precioParaElCliente', () => {
  it('el especial del cliente gana sobre la lista', () => {
    expect(precioParaElCliente(leche, 1, deJuan)).toBe(1000)
  })

  it('sin especial, la lista o el escalón como siempre', () => {
    expect(precioParaElCliente(leche, 1, SIN_PRECIOS_ESPECIALES)).toBe(1150)
    expect(precioParaElCliente(fideos, 12, deJuan)).toBe(900)
  })

  it('el especial gana también sobre el escalón mayorista', () => {
    const especial = preciosEspeciales([{ productoId: 'fideos', precio: 950 }])
    expect(precioParaElCliente(fideos, 12, especial)).toBe(950)
  })

  it('sin escalones, para Pedidos y Guías', () => {
    expect(precioParaElCliente(fideos, 12, SIN_PRECIOS_ESPECIALES, { conEscalones: false })).toBe(990)
  })
})

describe('precioAlCambiarDeCliente', () => {
  it('al elegir al cliente, lo que estaba a precio de lista pasa a su especial', () => {
    expect(precioAlCambiarDeCliente(1150, leche, 1, SIN_PRECIOS_ESPECIALES, deJuan)).toBe(1000)
  })

  it('al sacarlo, vuelve a la lista', () => {
    expect(precioAlCambiarDeCliente(1000, leche, 1, deJuan, SIN_PRECIOS_ESPECIALES)).toBe(1150)
  })

  it('un precio puesto a mano o de la balanza no se toca', () => {
    expect(precioAlCambiarDeCliente(1320, leche, 1, SIN_PRECIOS_ESPECIALES, deJuan)).toBe(1320)
  })
})

describe('el pedido por caja baja al mayorista (re-auditoría del 19-10)', () => {
  const bebida = { id: 'b', precio: 2500, escalonesDePrecio: [{ desde: 12, precio: 2000 }] }
  const sinPactos = new Map<string, number>()

  it('el pedido usa el escalón por la cantidad, como el mostrador y el servidor', () => {
    expect(precioParaElCliente(bebida, 24, sinPactos)).toBe(2000)
    expect(precioParaElCliente(bebida, 2, sinPactos)).toBe(2500)
  })

  it('al subir la cantidad, el precio automático pasa al mayorista; y vuelve si se baja', () => {
    expect(precioAlCambiarDeCantidad(2500, bebida, 1, 24, sinPactos)).toBe(2000)
    expect(precioAlCambiarDeCantidad(2000, bebida, 24, 3, sinPactos)).toBe(2500)
  })

  it('un precio escrito a mano no se toca, y el pactado gana siempre', () => {
    expect(precioAlCambiarDeCantidad(2300, bebida, 1, 24, sinPactos)).toBe(2300)
    const pactado = new Map([['b', 1800]])
    expect(precioAlCambiarDeCantidad(1800, bebida, 1, 24, pactado)).toBe(1800)
  })
})
