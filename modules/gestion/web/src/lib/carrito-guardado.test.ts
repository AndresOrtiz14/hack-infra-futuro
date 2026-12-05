import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('la cuenta del mostrador guardada', () => {
  let almacen: Map<string, string>

  beforeEach(() => {
    almacen = new Map<string, string>([['gestio.tenant', 'negocio-1']])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sobrevive a salir de Vender y volver', async () => {
    const { guardarCarrito, leerCarrito } = await import('./carrito-guardado')
    guardarCarrito([{ id: 'pan' }])
    expect(leerCarrito()).toEqual([{ id: 'pan' }])
  })

  it('AL CERRAR SESIÓN SE OLVIDA: el cajero que entra no ve la cuenta del anterior', async () => {
    const { guardarCarrito, leerCarrito, olvidarCarrito } = await import('./carrito-guardado')
    guardarCarrito([{ id: 'pan' }, { id: 'bebida' }])

    olvidarCarrito()

    expect(leerCarrito()).toEqual([])
    expect([...almacen.keys()].some((k) => k.startsWith('gestio:carrito:'))).toBe(false)
  })

  it('olvidar solo toca el carrito del negocio de la sesión', async () => {
    almacen.set('gestio:carrito:negocio-2', JSON.stringify({ items: [{ id: 'otro' }], guardadoEn: Date.now() }))
    const { guardarCarrito, olvidarCarrito } = await import('./carrito-guardado')
    guardarCarrito([{ id: 'pan' }])

    olvidarCarrito()

    expect(almacen.has('gestio:carrito:negocio-2')).toBe(true)
  })
})
