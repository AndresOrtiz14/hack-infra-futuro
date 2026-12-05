import { describe, expect, it } from 'vitest'
import type { Pedido } from '../api/pedidos'
import type { Producto } from '../api/productos'
import { renglonSinPrecio, renglonesParaVender } from './pedido-a-vender'

const producto = (p: Partial<Producto> & { id: string }): Producto =>
  ({ nombre: 'X', codigo: null, precio: 1000, costo: null, tasaIva: '19', unidad: 'un', stockMinimo: 0, activo: true, ...p }) as Producto

const pedido = (items: Pedido['items']): Pedido =>
  ({ id: 'ped-1', clienteId: 'c', fechaEntrega: '2026-10-19', estado: 'pendiente', items, total: 0 }) as unknown as Pedido

describe('el pedido que retira el cliente pasa a Vender', () => {
  it('lleva cada renglón con su precio y el IVA del producto, y junta el mismo producto', () => {
    const lista = renglonesParaVender(
      pedido([
        { id: '1', productoId: 'huevos', descripcion: 'Huevos', cantidad: 2, precioUnitario: null },
        { id: '2', productoId: 'huevos', descripcion: 'Huevos', cantidad: 1, precioUnitario: null },
        { id: '3', productoId: null, descripcion: 'Flete', cantidad: 1, precioUnitario: 2000 },
      ]),
      [producto({ id: 'huevos', nombre: 'Huevos', precio: 3000, tasaIva: '0', unidad: 'un' })],
    )
    expect(lista).toEqual([
      { id: 'huevos', productoId: 'huevos', descripcion: 'Huevos', precio: 3000, tasaIva: '0', cantidad: 3, descuento: 0, unidad: 'un' },
      { id: 'pedido-ped-1-2', productoId: null, descripcion: 'Flete', precio: 2000, tasaIva: '19', cantidad: 1, descuento: 0, unidad: 'un' },
    ])
  })

  it('el renglón escrito a mano sin precio no deja tomar el pedido', () => {
    expect(
      renglonSinPrecio([
        { productoId: '', descripcion: 'Seis bolsas de pan', cantidad: '6', precioUnitario: '' },
      ]),
    ).toBe('Seis bolsas de pan')
    expect(renglonSinPrecio([{ productoId: 'pan', descripcion: 'Pan', cantidad: '6', precioUnitario: '' }])).toBeNull()
  })
})
