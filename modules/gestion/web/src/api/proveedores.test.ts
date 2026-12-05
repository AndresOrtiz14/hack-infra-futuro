import { afterEach, describe, expect, it, vi } from 'vitest'
import { proveedoresApi } from './proveedores'

/**
 * Lo que la pantalla le pide al servidor sobre los proveedores quitados. Sin
 * `incluirQuitados`, la factura de un proveedor quitado decía solo "Proveedor";
 * sin `activar`, quitar a alguien no tenía vuelta atrás.
 */
describe('proveedoresApi', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const urls: { url: string; metodo: string }[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        urls.push({ url, metodo: init?.method ?? 'GET' })
        return { ok: true, status: 200, text: async () => '[]' } as unknown as Response
      }),
    )
    return urls
  }

  it('pide la lista con los quitados solo cuando se le dice', async () => {
    const urls = servidor()

    await proveedoresApi.listar()
    await proveedoresApi.listar({ incluirQuitados: true })

    expect(urls.map((u) => u.url)).toEqual(['/api/proveedores', '/api/proveedores?incluirQuitados=true'])
  })

  it('volver a poner a un quitado es un PATCH a activar', async () => {
    const urls = servidor()

    await proveedoresApi.activar('p2')

    expect(urls).toEqual([{ url: '/api/proveedores/p2/activar', metodo: 'PATCH' }])
  })
})
