import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL ERROR QUE TRAE SU CÓDIGO NO CAMBIA LO QUE YA SE LEÍA.
 *
 * `api()` ahora entrega el status y el `code` del servidor (`RespuestaConError`),
 * para la pantalla que decide según la regla que chocó. Pero hay pantallas que
 * distinguen por el TEXTO: la de Máquinas, por ejemplo, reconoce una ruta que
 * todavía no existe porque el mensaje empieza con "Cannot GET /" o es la frase
 * genérica del 404. Estas pruebas fijan que ese texto, el `instanceof Error` y
 * las dos clases de siempre siguen exactamente iguales.
 */

type Respuesta = { status: number; cuerpo?: unknown } | 'sin-conexion'

function servidor(respuesta: Respuesta) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (respuesta === 'sin-conexion') throw new TypeError('Failed to fetch')
      const texto = respuesta.cuerpo === undefined ? '' : JSON.stringify(respuesta.cuerpo)
      return {
        ok: respuesta.status < 400,
        status: respuesta.status,
        text: async () => texto,
        json: async () => JSON.parse(texto),
      } as unknown as Response
    }),
  )
}

async function errorDe(respuesta: Respuesta): Promise<unknown> {
  servidor(respuesta)
  const { http } = await import('./client')
  return http.get('/pagos-pos/conexiones').then(
    () => null,
    (e: unknown) => e,
  )
}

describe('el error de api()', () => {
  beforeEach(() => {
    const almacen = new Map<string, string>([['gestio.accessToken', 'token-de-prueba']])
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

  it('UNA RUTA QUE NO EXISTE: el texto de Nest llega tal cual, y además el 404', async () => {
    const error = await errorDe({
      status: 404,
      cuerpo: { statusCode: 404, message: 'Cannot GET /api/pagos-pos/conexiones', error: 'Not Found' },
    })
    const { RespuestaConError } = await import('./errores')

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Cannot GET /api/pagos-pos/conexiones')
    expect(error).toBeInstanceOf(RespuestaConError)
    expect((error as InstanceType<typeof RespuestaConError>).status).toBe(404)
    expect((error as InstanceType<typeof RespuestaConError>).codigo).toBeNull()
  })

  it('un 404 sin texto sigue diciendo la frase genérica, la misma que compara quien distingue por texto', async () => {
    const error = await errorDe({ status: 404 })
    const { mensajeDeRespuesta } = await import('./errores')

    expect((error as Error).message).toBe(mensajeDeRespuesta(404, undefined))
  })

  it('una regla del negocio: el mensaje del servidor, y su código aparte', async () => {
    const error = await errorDe({
      status: 409,
      cuerpo: { statusCode: 409, code: 'YA_HAY_UN_COBRO_EN_CURSO', message: 'Esta venta ya tiene un cobro en curso' },
    })

    expect((error as Error).message).toBe('Esta venta ya tiene un cobro en curso')
    expect((error as { codigo?: string }).codigo).toBe('YA_HAY_UN_COBRO_EN_CURSO')
    expect((error as { cuerpo?: unknown }).cuerpo).toEqual({
      statusCode: 409,
      code: 'YA_HAY_UN_COBRO_EN_CURSO',
      message: 'Esta venta ya tiene un cobro en curso',
    })
  })

  it('LOS NO DEL PLAN Y DEL MÓDULO APAGADO: su texto y su código, nunca "error interno"', async () => {
    // Desde el 24-10-2026 el servidor contesta 403 con estos dos códigos. El
    // texto ya dice qué hacer ("Esto no viene en tu plan..."), así que la
    // pantalla lo muestra tal cual en vez de la frase genérica del permiso.
    for (const [code, message] of [
      ['MODULO_FUERA_DEL_PLAN', 'Esto no viene en tu plan: tu plan no incluye Reportes.'],
      ['MODULO_APAGADO', 'El módulo Auditoría está apagado en tu negocio.'],
    ]) {
      const error = await errorDe({ status: 403, cuerpo: { statusCode: 403, code, message, modulo: 'x' } })
      expect((error as Error).message).toBe(message)
      expect((error as { codigo?: string }).codigo).toBe(code)
      expect((error as { status?: number }).status).toBe(403)
    }
  })

  it('el servidor caído sigue siendo ErrorDelSistemaError', async () => {
    const { ErrorDelSistemaError } = await import('./errores')
    expect(await errorDe({ status: 502 })).toBeInstanceOf(ErrorDelSistemaError)
  })

  it('sin conexión sigue siendo SinConexionError', async () => {
    const { SinConexionError } = await import('./errores')
    expect(await errorDe('sin-conexion')).toBeInstanceOf(SinConexionError)
  })

  it('un cuerpo que no es JSON no rompe nada: queda la frase por status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        text: async () => '<html>',
        json: async () => {
          throw new SyntaxError('Unexpected token <')
        },
      })),
    )
    const { http } = await import('./client')
    const { mensajeDeRespuesta } = await import('./errores')

    const error = await http.get('/x').then(
      () => null,
      (e: unknown) => e,
    )

    expect((error as Error).message).toBe(mensajeDeRespuesta(404, undefined))
    expect((error as { cuerpo?: unknown }).cuerpo).toBeNull()
  })
})

/**
 * LA SESIÓN SE ALARGA CON EL USO.
 *
 * El servidor, al renovar, entrega también una renovación nueva. Si el front
 * no la guarda, la de siempre vence a los 7 días del login y el cajero cae en
 * la pantalla de entrar en medio de un cobro.
 */
describe('renovar la sesión', () => {
  let almacen: Map<string, string>

  beforeEach(() => {
    almacen = new Map<string, string>([
      ['gestio.accessToken', 'access-vencido'],
      ['gestio.refreshToken', 'renovacion-vieja'],
    ])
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

  function servidorQueRenueva(cuerpoDeLaRenovacion: Record<string, string>) {
    const responder = (status: number, cuerpo: unknown) =>
      ({
        ok: status < 400,
        status,
        text: async () => JSON.stringify(cuerpo),
        json: async () => cuerpo,
      }) as unknown as Response
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/auth/refresh')) return responder(200, cuerpoDeLaRenovacion)
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization
        return auth === 'Bearer access-nuevo' ? responder(200, { ok: true }) : responder(401, {})
      }),
    )
  }

  it('guarda la renovación nueva que manda el servidor', async () => {
    servidorQueRenueva({ accessToken: 'access-nuevo', refreshToken: 'renovacion-nueva' })
    const { http } = await import('./client')

    await expect(http.get('/ventas')).resolves.toEqual({ ok: true })
    expect(almacen.get('gestio.accessToken')).toBe('access-nuevo')
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-nueva')
  })

  it('UN PEDIDO HECHO A MANO (el /auth/me del arranque) renueva tras su 401 y queda con la llave nueva', async () => {
    servidorQueRenueva({ accessToken: 'access-nuevo', refreshToken: 'renovacion-nueva' })
    const { renovarTrasUn401 } = await import('./client')

    await expect(renovarTrasUn401('access-vencido')).resolves.toBe(true)
    expect(almacen.get('gestio.accessToken')).toBe('access-nuevo')
  })

  it('si la renovación tampoco sirve, dice que no y no borra nada ni manda a /login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 401, text: async () => '{}', json: async () => ({}) }) as unknown as Response),
    )
    const location = { href: '/' }
    vi.stubGlobal('window', { location })
    const { renovarTrasUn401 } = await import('./client')

    await expect(renovarTrasUn401('access-vencido')).resolves.toBe(false)
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-vieja')
    expect(location.href).toBe('/')
  })

  it('con el servidor de antes, que no la manda, conserva la que había', async () => {
    servidorQueRenueva({ accessToken: 'access-nuevo' })
    const { http } = await import('./client')

    await http.get('/ventas')
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-vieja')
  })
})

describe('el tiempo máximo de espera', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
    vi.resetModules()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('UN PEDIDO QUE EL SERVIDOR NUNCA CONTESTA se corta con TiempoAgotadoError, en vez de esperar para siempre', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_ok, falla) => {
            init?.signal?.addEventListener('abort', () => falla(new DOMException('aborted', 'AbortError')))
          }),
      ),
    )
    const { http } = await import('./client')
    const { TiempoAgotadoError, SinConexionError } = await import('./errores')
    const pedido = http.post('/ventas', { a: 1 }, { tiempoMaximoMs: 30_000 }).then(
      () => null,
      (e: unknown) => e,
    )
    await vi.advanceTimersByTimeAsync(30_000)
    const error = await pedido
    expect(error).toBeInstanceOf(TiempoAgotadoError)
    // Sigue siendo "no llegó": quien ya distinguía el corte lo trata igual.
    expect(error).toBeInstanceOf(SinConexionError)
  })
})

/**
 * UN PEDIDO PUEDE IR A OTRO LOCAL SIN MOVER A LA PERSONA. La nota de crédito
 * hecha desde "Todos los locales" va al local elegido para la devolución; antes
 * el local guardado pisaba siempre al del pedido y la nota salía sin local.
 */
describe('el local de un pedido', () => {
  let enviado: Record<string, string> = {}

  beforeEach(() => {
    const almacen = new Map<string, string>([
      ['gestio.accessToken', 'token-de-prueba'],
      ['gestio.sucursal', 'consolidado'],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        enviado = init.headers as Record<string, string>
        return { ok: true, status: 200, text: async () => '{}' } as unknown as Response
      }),
    )
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sin decir nada, va el local donde está mirando', async () => {
    const { http } = await import('./client')
    await http.post('/notas-credito', {})
    expect(enviado['X-Sucursal']).toBe('consolidado')
  })

  it('con un local elegido, ese pedido va a ese local', async () => {
    const { api, enElLocal } = await import('./client')
    await api('/notas-credito', { method: 'POST', ...enElLocal('local-norte') })
    expect(enviado['X-Sucursal']).toBe('local-norte')
  })
})

describe('salir también en el servidor (19-10-2026)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('manda la renovación a /auth/salir sin esperar la respuesta', async () => {
    const llamadas: Array<{ url: string; init: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        llamadas.push({ url, init })
        return { ok: true, status: 204 } as Response
      }),
    )
    const { cerrarLaSesionEnElServidor } = await import('./client')
    cerrarLaSesionEnElServidor('renovacion-1')
    expect(llamadas).toHaveLength(1)
    expect(llamadas[0].url).toMatch(/\/auth\/salir$/)
    expect(JSON.parse(String(llamadas[0].init.body))).toEqual({ refreshToken: 'renovacion-1' })
    expect(llamadas[0].init.keepalive).toBe(true)
  })

  it('sin sesión no manda nada, y si la red falla no revienta', async () => {
    const fetchQueFalla = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    vi.stubGlobal('fetch', fetchQueFalla)
    const { cerrarLaSesionEnElServidor } = await import('./client')
    cerrarLaSesionEnElServidor(null)
    expect(fetchQueFalla).not.toHaveBeenCalled()
    expect(() => cerrarLaSesionEnElServidor('renovacion-1')).not.toThrow()
  })
})
