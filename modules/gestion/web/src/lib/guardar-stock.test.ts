import { expect, it } from 'vitest'
import { conDetalle } from '../api/error-con-detalle'
import { guardarStock, type InventarioParaGuardar } from './guardar-stock'

const celda = (id: string, campo: string, valor: number) => ({ id, campo, valor, fila: null })

function inventario(falla: (que: string) => Error | null = () => null) {
  const pedidos: string[] = []
  const anotar = async (que: string) => {
    pedidos.push(que)
    const error = falla(que)
    if (error !== null) throw error
    return undefined
  }
  const api: InventarioParaGuardar = {
    ajuste: (id, n, _, clave) => anotar(`contar ${id} ${n} ${clave}`),
    entrada: (id, n, _, bultos, clave) => anotar(`sumar ${id} ${n} ${bultos} ${clave}`),
    fijarMinimo: (id, n) => anotar(`mínimo ${id} ${n}`),
  }
  return { api, pedidos }
}
const clave = (c: { id: string; campo: string }) => `${c.campo}-${c.id}`

it('primero lo contado y después lo que llegó, aunque se haya escrito al revés', async () => {
  const { api, pedidos } = inventario()
  const r = await guardarStock(api, [celda('pan', 'minimo', 5), celda('pan', 'sumar', 12), celda('pan', 'stock', 3)], clave)
  expect(pedidos).toEqual(['contar pan 3 stock-pan', 'sumar pan 12 false sumar-pan', 'mínimo pan 5'])
  expect(r.guardadas).toHaveLength(3)
  expect(r.fallidos).toEqual([])
})

it('si el conteo no quedó, no se le suma encima, y los demás productos siguen', async () => {
  const { api, pedidos } = inventario((que) => (que.startsWith('contar pan') ? new Error('Sin conexión') : null))
  const r = await guardarStock(api, [celda('pan', 'stock', 3), celda('pan', 'sumar', 12), celda('té', 'sumar', 6)], clave)
  expect(pedidos).toEqual(['contar pan 3 stock-pan', 'sumar té 6 false sumar-té'])
  expect(r.guardadas.map((c) => c.id)).toEqual(['té'])
  expect(r.fallidos).toEqual([{ id: 'pan', motivo: 'Sin conexión' }])
})

it('contar y que calce no es un error', async () => {
  const { api } = inventario(() => conDetalle(new Error('Sin cambio'), 409, 'AJUSTE_SIN_CAMBIO'))
  const r = await guardarStock(api, [celda('pan', 'stock', 3)], clave)
  expect(r.fallidos).toEqual([])
})
