import { describe, expect, it } from 'vitest'
import { enlaceAVenta, sinElPedido, ventaPedida } from './abrir-venta'

describe('abrir una venta desde otra pantalla', () => {
  it('el enlace lleva a Mis ventas con la venta pedida', () => {
    expect(enlaceAVenta('v-816')).toBe('/ventas?abrir=v-816')
  })

  it('Mis ventas lee la venta que pide el enlace', () => {
    const url = new URL(enlaceAVenta('a b/c'), 'https://higestio.com')
    expect(ventaPedida(url.searchParams)).toBe('a b/c')
  })

  it('sin pedido, o vacío, no abre nada', () => {
    expect(ventaPedida(new URLSearchParams(''))).toBeNull()
    expect(ventaPedida(new URLSearchParams('abrir='))).toBeNull()
  })

  it('al usarlo se saca de la dirección y lo demás se queda', () => {
    expect(sinElPedido(new URLSearchParams('abrir=v-1&x=2')).toString()).toBe('x=2')
  })
})
