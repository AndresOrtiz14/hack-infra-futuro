import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LineaVentaResumen } from './ventas'

/**
 * El bucle de paginación de `ventasApi.todas`: lo usa el cierre de caja, que
 * tiene que sumar TODAS las ventas del turno. Un corte silencioso acá le
 * muestra al cajero un descuadre que no existe, así que se prueba con un
 * servidor simulado que corta de a páginas igual que el real.
 */
const almacen = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
})

/** Un servidor con `total` ventas que respeta `limite` y `offset`. */
function servidorCon(total: number) {
  const pedidos: { limite: number; offset: number }[] = []
  const fetchSimulado = vi.fn(async (url: string) => {
    const q = new URLSearchParams(url.split('?')[1] ?? '')
    const limite = Number(q.get('limite') ?? 100)
    const offset = Number(q.get('offset') ?? 0)
    pedidos.push({ limite, offset })
    const items = Array.from({ length: Math.max(0, Math.min(limite, total - offset)) }, (_, i) => ({
      id: `venta-${offset + i}`,
    }))
    // El cliente lee con `res.text()` y parsea él mismo (para tolerar 204).
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ items, total, limite, offset }),
    } as unknown as Response
  })
  vi.stubGlobal('fetch', fetchSimulado)
  return pedidos
}

describe('ventasApi.todas', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.tenant', 'tenant-de-prueba')
    vi.resetModules()
  })

  it('trae todo lo que cabe en una sola página sin pedir de más', async () => {
    const pedidos = servidorCon(51)
    const { ventasApi } = await import('./ventas')

    const ventas = await ventasApi.todas({ desde: '2026-01-01T00:00:00.000Z' })

    expect(ventas).toHaveLength(51)
    // Una sola vuelta: pedir una segunda página vacía es una consulta al vicio.
    expect(pedidos).toHaveLength(1)
  })

  it('sigue pidiendo hasta agotar cuando hay más que una página', async () => {
    const pedidos = servidorCon(1201)
    const { ventasApi } = await import('./ventas')

    const ventas = await ventasApi.todas({ desde: '2026-01-01T00:00:00.000Z' })

    expect(ventas).toHaveLength(1201)
    expect(pedidos.map((p) => p.offset)).toEqual([0, 500, 1000])
    // Ninguna venta repetida: el offset avanza por lo que trajo, no por lo pedido.
    expect(new Set(ventas.map((v) => v.id)).size).toBe(1201)
  })

  it('el freno duro corta en vez de colgar el navegador', async () => {
    // Un servidor que miente: dice que hay millones pero devuelve de a poco.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ items: [{ id: 'x' }], total: 9_000_000, limite: 500, offset: 0 }),
      })) as unknown as typeof fetch,
    )
    const { ventasApi } = await import('./ventas')

    const ventas = await ventasApi.todas({ desde: '2026-01-01T00:00:00.000Z' })

    expect(ventas).toHaveLength(40)
  })

  it('una respuesta vacía corta el bucle aunque el total diga otra cosa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ items: [], total: 500, limite: 500, offset: 0 }),
      })) as unknown as typeof fetch,
    )
    const { ventasApi } = await import('./ventas')

    expect(await ventasApi.todas({ desde: '2026-01-01T00:00:00.000Z' })).toEqual([])
  })
})

describe('ventasApi.listar · armado de la consulta', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.tenant', 'tenant-de-prueba')
    vi.resetModules()
  })

  it('manda cada estado como su propio parámetro', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return { ok: true, status: 200, text: async () => JSON.stringify({ items: [], total: 0, limite: 100, offset: 0 }) }
      }) as unknown as typeof fetch,
    )
    const { ventasApi } = await import('./ventas')

    await ventasApi.listar({ estado: ['emitida', 'congelada'], limite: 200 })

    expect(urls[0]).toContain('estado=emitida')
    expect(urls[0]).toContain('estado=congelada')
    expect(urls[0]).toContain('limite=200')
  })

  it('sin filtro no agrega una query vacía', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return { ok: true, status: 200, text: async () => JSON.stringify({ items: [], total: 0, limite: 100, offset: 0 }) }
      }) as unknown as typeof fetch,
    )
    const { ventasApi } = await import('./ventas')

    await ventasApi.listar()

    expect(urls[0].endsWith('/ventas')).toBe(true)
  })
})

/**
 * EL BUSCADOR TIENE QUE VIAJAR. Es la costura de la que cuelga todo el arreglo:
 * si `busca` no sale en la consulta, el servidor contesta el período entero, la
 * pantalla vuelve a filtrar las 100 cargadas y el bug queda igual que antes,
 * pero con todo el código nuevo puesto y nadie mirando.
 *
 * Y tiene que viajar A LOS DOS: al listado que llena la tabla y al resumen que
 * pinta el número grande de arriba. Si se le olvidara a uno, la pantalla
 * mostraría tres boletas con el total del mes encima.
 */
describe('ventasApi · el buscador viaja al servidor', () => {
  /** Guarda las URL pedidas y contesta un listado vacío. */
  function urlesPedidas(): string[] {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ items: [], total: 0, limite: 100, offset: 0, cantidad: 0, monto: 0 }),
        }
      }) as unknown as typeof fetch,
    )
    return urls
  }

  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.tenant', 'tenant-de-prueba')
    vi.resetModules()
  })

  it('el listado pregunta por lo buscado en vez de filtrar lo cargado', async () => {
    const urls = urlesPedidas()
    const { ventasApi } = await import('./ventas')

    await ventasApi.pagina({ busca: 'Jamón', limite: 100 })

    expect(new URLSearchParams(urls[0].split('?')[1]).get('busca')).toBe('Jamón')
  })

  it('el resumen pregunta por lo MISMO, para que el número grande no hable de otro mes', async () => {
    const urls = urlesPedidas()
    const { ventasApi } = await import('./ventas')

    await ventasApi.resumen({ desde: '2026-07-01T00:00:00.000Z', busca: 'Jamón' })

    expect(new URLSearchParams(urls[0].split('?')[1]).get('busca')).toBe('Jamón')
  })

  // Un buscador en blanco no es una búsqueda: mandarlo igual haría que el
  // servidor filtre por nada y la pantalla se vaciara sola.
  it('el buscador vacío o con puros espacios no se manda', async () => {
    const urls = urlesPedidas()
    const { ventasApi } = await import('./ventas')

    await ventasApi.pagina({ busca: '   ', limite: 100 })
    await ventasApi.pagina({ busca: '', limite: 100 })

    expect(urls[0]).not.toContain('busca=')
    expect(urls[1]).not.toContain('busca=')
  })

  it('lo escrito viaja recortado, como se busca', async () => {
    const urls = urlesPedidas()
    const { ventasApi } = await import('./ventas')

    await ventasApi.pagina({ busca: '  17 ', limite: 100 })

    expect(new URLSearchParams(urls[0].split('?')[1]).get('busca')).toBe('17')
  })
})

/**
 * LO QUE VALE UN RENGLÓN EN EL DETALLE DE MIS VENTAS.
 *
 * La venta de seis cervezas con la promo "6 por $6.000" mostraba el renglón en
 * $6.990 y abajo Total $6.000: el renglón no cuadraba con el total y parecía
 * que el sistema se había comido $990. La rebaja tiene que restarse, igual que
 * en el papel, en el servidor y en la nota de crédito.
 */
describe('totalLinea', () => {
  /** Como lo lista el backend: precio de góndola, rebaja en pesos brutos. */
  function renglon(parcial: Partial<LineaVentaResumen> = {}): LineaVentaResumen {
    return {
      id: 'l-cerveza',
      productoId: 'p-cerveza',
      descripcion: 'Cerveza lata',
      cantidad: 6,
      unidadMedida: 'un',
      precioUnitario: 979,
      precioUnitarioBruto: 1165,
      tasaIva: 19,
      subtotal: 5042,
      ...parcial,
    }
  }

  it('con promoción vale lo que se cobró, no el precio de lista', async () => {
    const { totalLinea } = await import('./ventas')

    expect(totalLinea(renglon({ descuento: 990 }))).toBe(6000)
  })

  it('sin rebaja es el precio de góndola por la cantidad', async () => {
    const { totalLinea } = await import('./ventas')

    expect(totalLinea(renglon())).toBe(6990)
    expect(totalLinea(renglon({ descuento: 0 }))).toBe(6990)
  })

  it('lo vendido por kilo se redondea al peso, como en la venta', async () => {
    const { totalLinea } = await import('./ventas')

    const pan = renglon({ descripcion: 'Pan batido', cantidad: 1.2, precioUnitarioBruto: 2490, unidadMedida: 'kg' })
    expect(totalLinea(pan)).toBe(2988)
  })

  it('una rebaja que se come la línea entera la deja en cero, nunca en negativo', async () => {
    const { totalLinea } = await import('./ventas')

    expect(totalLinea(renglon({ descuento: 6990 }))).toBe(0)
  })

  it('la línea vieja sin precio bruto sigue cayendo al subtotal', async () => {
    const { totalLinea } = await import('./ventas')

    expect(totalLinea(renglon({ precioUnitarioBruto: null, subtotal: 5874 }))).toBe(5874)
  })
})

/**
 * VOLVER A MANDAR AL SII gasta un folio: el servidor lo deja a un
 * administrador o a quien trae la clave de uno. Sin la clave en el cuerpo, el
 * cajero que no es administrador se quedaba con un 403 y sin cómo pedirla.
 */
describe('volver a mandar al SII lleva la clave del administrador', () => {
  function servidorQueAnota() {
    const cuerpos: Array<{ url: string; cuerpo: unknown }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        cuerpos.push({ url, cuerpo: init?.body ? JSON.parse(String(init.body)) : null })
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ folioNuevo: 2, folioAnulado: 1, conCambios: false, reenviosSinCambiosQuedan: 1, reenviadas: 0, sinReenviar: [] }),
        } as unknown as Response
      }),
    )
    return cuerpos
  }

  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.tenant', 'tenant-de-prueba')
    vi.resetModules()
  })

  it('una venta: con la clave y, si viene, el cliente corregido', async () => {
    const cuerpos = servidorQueAnota()
    const { ventasApi } = await import('./ventas')
    await ventasApi.reenviar('v1', null, '1234')
    await ventasApi.reenviar('v1', { rut: '1-9', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null }, '1234')
    expect(cuerpos[0].cuerpo).toEqual({ clave: '1234' })
    expect(cuerpos[1].cuerpo).toMatchObject({ clave: '1234', receptor: { rut: '1-9' } })
  })

  it('el administrador no manda clave', async () => {
    const cuerpos = servidorQueAnota()
    const { ventasApi } = await import('./ventas')
    await ventasApi.reenviar('v1', null, null)
    expect(cuerpos[0].cuerpo).toEqual({})
  })

  it('todas: con la clave', async () => {
    const cuerpos = servidorQueAnota()
    const { ventasApi } = await import('./ventas')
    await ventasApi.reenviarRechazadas('1234')
    expect(cuerpos[0].url).toContain('/ventas/reenviar-rechazadas')
    expect(cuerpos[0].cuerpo).toEqual({ clave: '1234' })
  })
})

describe('ventasApi.listar', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    vi.resetModules()
  })

  it('las ventas de un cliente se piden por su id: el filtro va al servidor', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return { ok: true, status: 200, text: async () => '{"items":[],"total":0}' } as unknown as Response
      }),
    )
    const { ventasApi } = await import('./ventas')

    await ventasApi.listar({ clienteId: 'c1', limite: 50 })

    expect(new URLSearchParams(urls[0].split('?')[1]).get('clienteId')).toBe('c1')
  })
})
