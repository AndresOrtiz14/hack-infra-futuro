import { afterEach, describe, expect, it, vi } from 'vitest'
import { comprasApi } from './proveedores'

/**
 * Revisión del 28-11-2026: anular una compra saca del stock lo que metió,
 * revierte el costo y borra la deuda con el proveedor, y lo hacía cualquiera
 * con el permiso de Gastos. Ahora el servidor pide la clave de un
 * administrador, y la pantalla la manda.
 */
describe('anular una compra lleva la clave del administrador', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('la clave viaja en el cuerpo del pedido', async () => {
    const pedidos: Array<{ url: string; metodo?: string; cuerpo: unknown }> = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        pedidos.push({ url, metodo: init?.method, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined })
        return { ok: true, status: 200, text: async () => '' } as unknown as Response
      }),
    )

    await comprasApi.anular('compra-1', 'clave-del-dueno')

    expect(pedidos).toHaveLength(1)
    expect(pedidos[0].url).toContain('/facturas-compra/compra-1/anular')
    expect(pedidos[0].metodo).toBe('PATCH')
    expect(pedidos[0].cuerpo).toEqual({ clave: 'clave-del-dueno' })
  })
})
