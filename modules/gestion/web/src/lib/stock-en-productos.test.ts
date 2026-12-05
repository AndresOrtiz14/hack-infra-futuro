import { afterEach, describe, expect, it } from 'vitest'
import type { Stock } from '../api/inventario'
import { claveDeMemoria, olvidarTodo, recordado, recordar } from './memoria-de-pantalla'
import { CLAVE_DE_LAS_FICHAS, fichasPorProducto, stockDeLaFila } from './stock-en-productos'

const ficha = (productoId: string, cantidad: number, bajoMinimo = false): Stock => ({
  productoId,
  cantidad,
  stockMinimo: 5,
  bajoMinimo,
})

afterEach(() => olvidarTodo())

describe('la columna Stock de Productos', () => {
  it('dice cuánto queda de cada producto, con su unidad si se pesa', () => {
    const fichas = fichasPorProducto([ficha('pan', 12), ficha('queso', 0.5)])
    expect(stockDeLaFila(fichas.get('pan'), 'un')?.texto).toBe('12')
    expect(stockDeLaFila(fichas.get('queso'), 'kg')?.texto).toBe('0,5 kg')
  })

  it('el producto sin ficha queda en blanco, no en cero', () => {
    expect(stockDeLaFila(fichasPorProducto([]).get('corte-de-pelo'), 'un')).toBeNull()
    expect(fichasPorProducto(null).size).toBe(0)
  })

  it('lo vendido de más se lee como 0 y el faltante aparte, en rojo', () => {
    const fila = stockDeLaFila(ficha('bebida', -3), 'un')
    expect(fila).toMatchObject({ texto: '0', faltan: '3' })
    expect(fila?.tono).toContain('text-error')
  })

  it('bajo el mínimo va en ámbar, como en Stock', () => {
    expect(stockDeLaFila(ficha('arroz', 2, true), 'un')?.tono).toContain('text-alerta')
  })

  it('USA LA MISMA MEMORIA QUE STOCK: lo que trajo Stock lo ve Productos sin pedirlo', () => {
    const quien = { tenantId: 't1', usuarioId: 'u1' }
    // Lo que deja recordado la pantalla Stock al traer sus fichas.
    recordar(claveDeMemoria('stock:existencias', quien, 'local-1')!, [ficha('pan', 7)])
    // Lo que busca Productos con su clave.
    const visto = recordado<Stock[]>(claveDeMemoria(CLAVE_DE_LAS_FICHAS, quien, 'local-1')!)
    expect(visto).toEqual([ficha('pan', 7)])
  })
})
