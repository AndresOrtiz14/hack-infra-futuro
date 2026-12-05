import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL FOLIO QUE VA AL PAPEL. Se prueba con un servidor simulado que contesta como
 * el real: el documento con su folio, y el timbre en 404 mientras no exista.
 */
const almacen = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
})

type Respuesta = { status: number; cuerpo?: unknown } | 'sin-conexion'

/** Contesta en orden lo que se le da por cada ruta, y anota lo que le pidieron. */
function servidor(rutas: { documento: Respuesta[]; timbre?: Respuesta; qr?: Respuesta }) {
  const pedidos: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const esTimbre = url.endsWith('/timbre')
      const esQr = url.endsWith('/qr')
      pedidos.push(esTimbre ? 'timbre' : esQr ? 'qr' : 'documento')
      const respuesta = esTimbre
        ? (rutas.timbre ?? { status: 404 })
        : esQr
          ? (rutas.qr ?? { status: 404 })
          : (rutas.documento.shift() ?? { status: 404 })
      if (respuesta === 'sin-conexion') throw new TypeError('Failed to fetch')
      return {
        ok: respuesta.status < 400,
        status: respuesta.status,
        text: async () => (respuesta.cuerpo ? JSON.stringify(respuesta.cuerpo) : ''),
        json: async () => respuesta.cuerpo ?? {},
        blob: async () => new Blob(['png']),
      } as unknown as Response
    }),
  )
  return pedidos
}

const boleta = { dteId: 'd1', tipoDte: 39, tipoDteDescripcion: 'Boleta electrónica', folio: 1234, estado: 'timbrado', trackId: null }
const sinEsperar = { esperaMs: 0 }

describe('dteApi.paraElPapel', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    vi.resetModules()
  })

  it('trae el folio apenas la venta se emite, aunque el timbre todavía no exista', async () => {
    servidor({ documento: [{ status: 200, cuerpo: boleta }], timbre: { status: 404 } })
    const { dteApi } = await import('./dte')

    const papel = await dteApi.paraElPapel('venta-1', sinEsperar)

    expect(papel).toEqual({ tipoDte: 39, folio: 1234, timbrePng: null, qrPng: null, urlConsulta: null })
  })

  it('trae el QR de la consulta pública y su enlace, para imprimirlos bajo la leyenda del SII', async () => {
    const conEnlace = { ...boleta, urlConsulta: 'https://higestio.com/boleta/d1' }
    servidor({ documento: [{ status: 200, cuerpo: conEnlace }], timbre: { status: 404 }, qr: { status: 200 } })
    const { dteApi } = await import('./dte')

    const papel = await dteApi.paraElPapel('venta-1', sinEsperar)

    expect(papel.qrPng).toMatch(/^blob:/)
    expect(papel.urlConsulta).toBe('https://higestio.com/boleta/d1')
  })

  it('con el timbre ya armado, lo trae para imprimirlo', async () => {
    servidor({ documento: [{ status: 200, cuerpo: boleta }], timbre: { status: 200 } })
    const { dteApi } = await import('./dte')

    const papel = await dteApi.paraElPapel('venta-1', sinEsperar)

    expect(papel.folio).toBe(1234)
    expect(papel.timbrePng).toMatch(/^blob:/)
  })

  it('si el documento tarda un instante en aparecer, vuelve a preguntar', async () => {
    const pedidos = servidor({ documento: [{ status: 404 }, { status: 200, cuerpo: boleta }] })
    const { dteApi } = await import('./dte')

    const papel = await dteApi.paraElPapel('venta-1', sinEsperar)

    expect(papel.folio).toBe(1234)
    expect(pedidos.filter((p) => p === 'documento')).toHaveLength(2)
  })

  it('SIN FOLIO NO ROMPE EL MOSTRADOR: devuelve vacío y no pide un timbre que no puede existir', async () => {
    const pedidos = servidor({ documento: [{ status: 404 }, { status: 404 }, { status: 404 }] })
    const { dteApi } = await import('./dte')

    const papel = await dteApi.paraElPapel('venta-1', sinEsperar)

    expect(papel).toEqual({ tipoDte: null, folio: null, timbrePng: null, qrPng: null, urlConsulta: null })
    expect(pedidos).not.toContain('timbre')
    expect(pedidos).not.toContain('qr')
  })

  it('sin conexión tampoco lanza', async () => {
    servidor({ documento: ['sin-conexion', 'sin-conexion', 'sin-conexion'] })
    const { dteApi } = await import('./dte')

    await expect(dteApi.paraElPapel('venta-1', sinEsperar)).resolves.toEqual({
      tipoDte: null,
      folio: null,
      timbrePng: null,
      qrPng: null,
      urlConsulta: null,
    })
  })
})
