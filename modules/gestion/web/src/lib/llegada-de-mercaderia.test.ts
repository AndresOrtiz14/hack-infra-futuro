import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ANOTAR QUE LLEGÓ MERCADERÍA, CONTRA UN SERVIDOR SIMULADO.
 *
 * Se prueba con el cliente de verdad (`inventarioApi` sobre `api()`) y un
 * `fetch` falso, porque el error vivía justo en el medio: el servidor de
 * producción contestaba `registrado` como TEXTO, el cliente hacía `JSON.parse`
 * y la llegada que ya había sumado se veía como un error. La ficha de producto
 * nuevo reintentaba seis veces y 20 quedaba en 120.
 */
const almacen = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
})

interface Pedido {
  url: string
  cuerpo: Record<string, unknown>
}

/**
 * Un servidor con un stock de verdad: suma la entrada, y si la misma clave
 * llega dos veces no la vuelve a sumar (como el backend).
 *
 * `comoContesta` elige cómo responde la entrada: `texto` es el servidor de hoy
 * (la palabra suelta), `json` el arreglado.
 */
function servidor({
  comoContesta,
  cortesAntesDeContestar = 0,
}: {
  comoContesta: 'texto' | 'json'
  /** La entrada queda hecha, pero las primeras N respuestas se pierden por el wifi. */
  cortesAntesDeContestar?: number
}) {
  const pedidos: Pedido[] = []
  const claves = new Set<string>()
  const estado = { stock: 0, vencimientos: [] as Array<{ cantidad: number; fecha: string }> }
  let cortes = cortesAntesDeContestar

  const responder = (status: number, texto: string) =>
    ({ ok: status < 400, status, text: async () => texto, json: async () => JSON.parse(texto) }) as unknown as Response

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const cuerpo = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>
      pedidos.push({ url, cuerpo })
      if (url.endsWith('/entrada')) {
        const clave = cuerpo.claveIdempotencia as string | undefined
        const repetida = clave !== undefined && claves.has(clave)
        if (!repetida) {
          estado.stock += cuerpo.cantidad as number
          if (clave !== undefined) claves.add(clave)
        }
        if (cortes > 0) {
          cortes -= 1
          throw new TypeError('Failed to fetch')
        }
        const resultado = repetida ? 'ya-estaba' : 'registrado'
        return responder(201, comoContesta === 'texto' ? resultado : JSON.stringify({ resultado }))
      }
      if (url.includes('/inventario/vencimientos/')) {
        estado.vencimientos.push({ cantidad: cuerpo.cantidad as number, fecha: cuerpo.fecha as string })
        return responder(201, JSON.stringify({ id: 'lote-1' }))
      }
      if (url.endsWith('/minimo')) return responder(200, JSON.stringify({ stockMinimo: cuerpo.stockMinimo }))
      return responder(404, JSON.stringify({ message: 'no existe' }))
    }),
  )
  return { pedidos, estado }
}

const sinEsperar = async () => {}

describe('la ficha de producto nuevo con "Stock que llegó"', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    vi.resetModules()
  })

  it('con el servidor de hoy, que contesta en texto, 20 quedan en 20 y no en 120', async () => {
    const { pedidos, estado } = servidor({ comoContesta: 'texto' })
    const { inventarioApi } = await import('../api/inventario')
    const { cargarStockDelProductoNuevo } = await import('./llegada-de-mercaderia')

    const falta = await cargarStockDelProductoNuevo(
      inventarioApi,
      'pan-1',
      { stock: 20, minimo: 5 },
      { esperar: sinEsperar },
    )

    expect(estado.stock).toBe(20)
    expect(pedidos.filter((p) => p.url.endsWith('/entrada'))).toHaveLength(1)
    expect(falta).toEqual({ faltaEntrada: false, faltaMinimo: false })
  })

  it('si se corta la respuesta, el reintento manda la MISMA clave y no suma de nuevo', async () => {
    const { pedidos, estado } = servidor({ comoContesta: 'json', cortesAntesDeContestar: 2 })
    const { inventarioApi } = await import('../api/inventario')
    const { cargarStockDelProductoNuevo } = await import('./llegada-de-mercaderia')

    const falta = await cargarStockDelProductoNuevo(
      inventarioApi,
      'pan-1',
      { stock: 20, minimo: null },
      { esperar: sinEsperar },
    )

    const entradas = pedidos.filter((p) => p.url.endsWith('/entrada'))
    expect(entradas).toHaveLength(3)
    const claves = new Set(entradas.map((p) => p.cuerpo.claveIdempotencia))
    expect(claves.size).toBe(1)
    expect([...claves][0]).toEqual(expect.any(String))
    expect(estado.stock).toBe(20)
    expect(falta.faltaEntrada).toBe(false)
  })

  it('dos productos distintos no comparten la clave', async () => {
    const { pedidos } = servidor({ comoContesta: 'json' })
    const { inventarioApi } = await import('../api/inventario')
    const { cargarStockDelProductoNuevo } = await import('./llegada-de-mercaderia')

    await cargarStockDelProductoNuevo(inventarioApi, 'pan-1', { stock: 20, minimo: null }, { esperar: sinEsperar })
    await cargarStockDelProductoNuevo(inventarioApi, 'pan-2', { stock: 20, minimo: null }, { esperar: sinEsperar })

    const [a, b] = pedidos.map((p) => p.cuerpo.claveIdempotencia)
    expect(a).not.toBe(b)
  })

  it('sin stock ni mínimo no manda nada', async () => {
    const { pedidos } = servidor({ comoContesta: 'json' })
    const { inventarioApi } = await import('../api/inventario')
    const { cargarStockDelProductoNuevo } = await import('./llegada-de-mercaderia')

    const falta = await cargarStockDelProductoNuevo(
      inventarioApi,
      'pan-1',
      { stock: 0, minimo: null },
      { esperar: sinEsperar },
    )

    expect(pedidos).toHaveLength(0)
    expect(falta).toEqual({ faltaEntrada: false, faltaMinimo: false })
  })
})

describe('el botón "Llegó" de la pantalla Stock', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    vi.resetModules()
  })

  const llegada = {
    productoId: 'yogurt-1',
    cantidad: 2,
    enBultos: true,
    unidadesQueVencen: 24,
    vence: '2026-09-24',
    clave: 'llegada-de-prueba-1',
  }

  it('con el servidor de hoy, la entrada no se ve como error y la fecha de vencimiento se guarda', async () => {
    const { estado } = servidor({ comoContesta: 'texto' })
    const { inventarioApi } = await import('../api/inventario')
    const { anotarLlegada } = await import('./llegada-de-mercaderia')

    const resultado = await anotarLlegada(inventarioApi, llegada, { vencimientoAnotado: false })

    expect(resultado).toEqual({ yaEstaba: false })
    // Lo que vence son las unidades, no los dos sacos.
    expect(estado.vencimientos).toEqual([{ cantidad: 24, fecha: '2026-09-24' }])
  })

  it('en una caja elegida, la entrada dice cuál: el servidor convierte con esa', async () => {
    const entradas: unknown[][] = []
    const { anotarLlegada } = await import('./llegada-de-mercaderia')
    await anotarLlegada(
      {
        entrada: (...args: unknown[]) => {
          entradas.push(args)
          return Promise.resolve(undefined)
        },
        fijarMinimo: () => Promise.resolve(),
        anotarVencimiento: () => Promise.resolve(),
      },
      { ...llegada, vence: '', presentacionId: 'caja-24' },
      { vencimientoAnotado: false },
    )
    expect(entradas).toEqual([['yogurt-1', 2, 'compra', true, 'llegada-de-prueba-1', 'caja-24']])
  })

  it('volver a apretar después de un corte no suma otra vez y avisa que ya estaba', async () => {
    const { estado } = servidor({ comoContesta: 'json', cortesAntesDeContestar: 1 })
    const { inventarioApi } = await import('../api/inventario')
    const { anotarLlegada } = await import('./llegada-de-mercaderia')
    const avance = { vencimientoAnotado: false }

    await expect(anotarLlegada(inventarioApi, llegada, avance)).rejects.toThrow('No pudimos conectarnos')
    const segundo = await anotarLlegada(inventarioApi, llegada, avance)

    expect(estado.stock).toBe(2)
    expect(segundo).toEqual({ yaEstaba: true })
    // Y la fecha, que no alcanzó a mandarse en el primero, queda anotada una vez.
    expect(estado.vencimientos).toHaveLength(1)
  })

  it('si la fecha ya quedó anotada, reintentar no la anota dos veces', async () => {
    const { estado } = servidor({ comoContesta: 'json' })
    const { inventarioApi } = await import('../api/inventario')
    const { anotarLlegada } = await import('./llegada-de-mercaderia')
    const avance = { vencimientoAnotado: false }

    await anotarLlegada(inventarioApi, llegada, avance)
    await anotarLlegada(inventarioApi, llegada, avance)

    expect(estado.vencimientos).toHaveLength(1)
    expect(estado.stock).toBe(2)
  })

  it('sin fecha no anota vencimiento', async () => {
    const { estado } = servidor({ comoContesta: 'json' })
    const { inventarioApi } = await import('../api/inventario')
    const { anotarLlegada } = await import('./llegada-de-mercaderia')

    await anotarLlegada(inventarioApi, { ...llegada, vence: '' }, { vencimientoAnotado: false })

    expect(estado.vencimientos).toHaveLength(0)
  })
})
