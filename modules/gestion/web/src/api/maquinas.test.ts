import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL CONTRATO DE CONECTAR UNA MÁQUINA, contra un servidor simulado.
 *
 * Lo que importa probar acá es lo de la credencial pegada: que va a la ruta del
 * contrato con el campo que el backend espera, y que un rechazo del proveedor no
 * cierra la sesión de HiGestio. Ese último es el riesgo de verdad: el cliente
 * manda al login con cualquier 401, y con la credencial un 401 puede querer
 * decir "esa credencial no sirve". Al dueño le pasaría que, por escribir mal una
 * letra, pierde lo que acababa de pegar y aparece en la pantalla de entrar.
 */

const almacen = new Map<string, string>()

interface Pedido {
  url: string
  metodo: string
  cuerpo: unknown
}

type Respuesta = { status: number; cuerpo?: unknown }

/** Contesta en orden lo que se le da, y anota lo que le pidieron. */
function servidor(respuestas: Respuesta[]): Pedido[] {
  const pedidos: Pedido[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      pedidos.push({ url, metodo: init?.method ?? 'GET', cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined })
      const r = respuestas.shift() ?? { status: 404, cuerpo: { statusCode: 404, message: `Cannot POST ${url}` } }
      const texto = r.cuerpo === undefined ? '' : JSON.stringify(r.cuerpo)
      return {
        ok: r.status < 400,
        status: r.status,
        text: async () => texto,
        json: async () => (texto ? JSON.parse(texto) : {}),
      } as unknown as Response
    }),
  )
  return pedidos
}

/** Adónde mandó el navegador el cliente, si lo mandó a alguna parte. */
let adonde: string

describe('conectar pegando la credencial', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.refreshToken', 'renovacion')
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    adonde = ''
    vi.stubGlobal('window', {
      location: {
        get href() {
          return adonde
        },
        set href(valor: string) {
          adonde = valor
        },
      },
    })
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('va a la ruta del proveedor con el campo credencial, y devuelve la conexión', async () => {
    const pedidos = servidor([{ status: 201, cuerpo: { id: 'conexion-1' } }])
    const { maquinasApi } = await import('./maquinas')

    const { id } = await maquinasApi.conectarConCredencial('mercadopago', 'credencial-inventada-de-prueba')

    expect(id).toBe('conexion-1')
    expect(pedidos).toEqual([
      {
        url: '/api/pagos-pos/conexiones/mercadopago/credencial',
        metodo: 'POST',
        cuerpo: { credencial: 'credencial-inventada-de-prueba' },
      },
    ])
  })

  it('UNA CREDENCIAL RECHAZADA NO CIERRA LA SESIÓN: llega con su código y la sesión queda intacta', async () => {
    const pedidos = servidor([
      {
        status: 401,
        cuerpo: { statusCode: 401, code: 'CREDENCIAL_RECHAZADA', message: 'Mercado Pago no aceptó esa credencial' },
      },
    ])
    const { maquinasApi } = await import('./maquinas')
    const { detalleDelError } = await import('./error-con-detalle')

    const error = await maquinasApi.conectarConCredencial('mercadopago', 'no-sirve').catch((e: unknown) => e)

    expect((error as Error).message).toBe('Mercado Pago no aceptó esa credencial')
    expect(detalleDelError(error)).toEqual({ status: 401, codigo: 'CREDENCIAL_RECHAZADA' })
    // Ni renovó, ni volvió a preguntar, ni mandó al login.
    expect(pedidos).toHaveLength(1)
    expect(almacen.get('gestio.accessToken')).toBe('token-de-prueba')
    expect(adonde).toBe('')
  })

  it('un 401 que SÍ es de la sesión la renueva y repite el pedido, que no había guardado nada', async () => {
    const pedidos = servidor([
      // El primer intento va sin el reintento de sesión, así que el 401 vuelve
      // tal cual; recién el segundo pasa por la puerta normal, que la renueva.
      { status: 401, cuerpo: { statusCode: 401, message: 'Unauthorized' } },
      { status: 401, cuerpo: { statusCode: 401, message: 'Unauthorized' } },
      { status: 200, cuerpo: { accessToken: 'token-nuevo' } },
      { status: 201, cuerpo: { id: 'conexion-2' } },
    ])
    const { maquinasApi } = await import('./maquinas')

    const { id } = await maquinasApi.conectarConCredencial('tuu', 'clave-inventada-de-prueba')

    expect(id).toBe('conexion-2')
    expect(pedidos.map((p) => `${p.metodo} ${p.url}`)).toEqual([
      'POST /api/pagos-pos/conexiones/tuu/credencial',
      'POST /api/pagos-pos/conexiones/tuu/credencial',
      'POST /api/auth/refresh',
      'POST /api/pagos-pos/conexiones/tuu/credencial',
    ])
    expect(almacen.get('gestio.accessToken')).toBe('token-nuevo')
    expect(adonde).toBe('')
  })

  it('las formas de conectar se leen de la ruta de proveedores', async () => {
    const pedidos = servidor([
      { status: 200, cuerpo: [{ proveedor: 'mercadopago', forma: 'boton', disponible: true, formas: ['boton', 'credencial'] }] },
    ])
    const { maquinasApi } = await import('./maquinas')

    const lista = await maquinasApi.proveedores()

    expect(pedidos[0]).toMatchObject({ url: '/api/pagos-pos/proveedores', metodo: 'GET' })
    expect(lista[0].formas).toEqual(['boton', 'credencial'])
  })
})
