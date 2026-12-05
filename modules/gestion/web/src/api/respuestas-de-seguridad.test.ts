import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * LAS RESPUESTAS NUEVAS DEL BACKEND ENDURECIDO, como las ve la persona.
 *
 * El backend empieza a frenar (429) los ingresos fallidos, las claves de
 * administrador mal puestas y los pedidos de más a las páginas públicas; a
 * rechazar (400) las claves demasiado comunes; y a contestar 403 a quien no es
 * administrador en lo fiscal. En todos esos casos lo que se tiene que leer en
 * pantalla es lo que dijo el servidor, y ninguno puede cerrar la sesión: eso
 * es solo del 401.
 */

type Almacen = Map<string, string>

function conSesion(): Almacen {
  const almacen: Almacen = new Map([
    ['gestio.accessToken', 'access-de-hoy'],
    ['gestio.refreshToken', 'renovacion-de-hoy'],
    ['gestio.tenant', 'Minimarket Don Claudio'],
    ['gestio.sucursal', 'local-1'],
  ])
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => almacen.get(k) ?? null,
    setItem: (k: string, v: string) => void almacen.set(k, v),
    removeItem: (k: string) => void almacen.delete(k),
  })
  return almacen
}

const respuesta = (status: number, cuerpo?: unknown) => {
  const texto = cuerpo === undefined ? '' : JSON.stringify(cuerpo)
  return {
    ok: status < 400,
    status,
    text: async () => texto,
    json: async () => JSON.parse(texto),
  } as unknown as Response
}

/** Un servidor que contesta siempre lo mismo y anota qué token le llegó. */
function servidor(status: number, cuerpo?: unknown) {
  const tokens: Array<string | undefined> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      tokens.push((init?.headers as Record<string, string> | undefined)?.Authorization)
      return respuesta(status, cuerpo)
    }),
  )
  return tokens
}

async function fallo(promesa: Promise<unknown>): Promise<Error> {
  return promesa.then(
    () => {
      throw new Error('se esperaba que fallara')
    },
    (e: unknown) => e as Error,
  )
}

describe('textoDelServidor y mensajeDeRespuesta', () => {
  beforeEach(() => vi.resetModules())

  it('lee `message` y también `mensaje`', async () => {
    const { textoDelServidor } = await import('./errores')
    expect(textoDelServidor({ message: 'Esa clave es demasiado común' })).toBe('Esa clave es demasiado común')
    expect(textoDelServidor({ mensaje: 'Espera 15 minutos' })).toBe('Espera 15 minutos')
    expect(textoDelServidor({ message: ['la clave es corta', 'lleva tu usuario'] })).toBe('la clave es corta, lleva tu usuario')
  })

  it('el relleno en inglés de Nest no cuenta como mensaje', async () => {
    const { textoDelServidor, mensajeDeRespuesta, DEMASIADOS_INTENTOS } = await import('./errores')
    expect(textoDelServidor({ message: 'ThrottlerException: Too Many Requests' })).toBeUndefined()
    expect(textoDelServidor({ message: 'Forbidden resource' })).toBeUndefined()
    expect(mensajeDeRespuesta(429, 'ThrottlerException: Too Many Requests')).toBe(DEMASIADOS_INTENTOS)
    expect(mensajeDeRespuesta(403, 'Forbidden resource')).toMatch(/no tiene permiso/)
  })

  it('el 429 dice lo que mandó el servidor, que sabe cuánto hay que esperar', async () => {
    const { mensajeDeRespuesta } = await import('./errores')
    expect(mensajeDeRespuesta(429, 'Demasiadas claves equivocadas. Espera 15 minutos.')).toBe(
      'Demasiadas claves equivocadas. Espera 15 minutos.',
    )
  })
})

describe('api(): lo que no es 401 no cierra la sesión', () => {
  let almacen: Almacen
  let irA: string | undefined

  beforeEach(() => {
    almacen = conSesion()
    irA = undefined
    vi.stubGlobal('window', {
      location: {
        set href(destino: string) {
          irA = destino
        },
      },
    })
    vi.resetModules()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('429 por claves de administrador mal puestas: el mensaje del servidor y la sesión intacta', async () => {
    servidor(429, {
      statusCode: 429,
      code: 'DEMASIADOS_INTENTOS_CON_LA_CLAVE',
      message: 'Muchos intentos con la clave del administrador. Espera 15 minutos.',
      reintentarEnSegundos: 900,
    })
    const { cajaApi } = await import('./caja')

    for (const intento of [
      () => cajaApi.reabrirCierre('c-1', 'clave-mala', 'faltó contar'),
      () => cajaApi.hacerPrincipal('cuenta-1', 'clave-mala'),
      () => cajaApi.eliminarCuenta('cuenta-1', 'clave-mala'),
    ]) {
      const error = await fallo(intento())
      expect(error.message).toBe('Muchos intentos con la clave del administrador. Espera 15 minutos.')
      expect((error as { codigo?: string }).codigo).toBe('DEMASIADOS_INTENTOS_CON_LA_CLAVE')
    }
    expect(almacen.get('gestio.accessToken')).toBe('access-de-hoy')
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-de-hoy')
    expect(irA).toBeUndefined()
  })

  it('el tope de 10 por minuto de Nest, que viene en inglés, se dice en castellano', async () => {
    servidor(429, { statusCode: 429, message: 'ThrottlerException: Too Many Requests' })
    const { cajaApi } = await import('./caja')
    const { DEMASIADOS_INTENTOS } = await import('./errores')

    expect((await fallo(cajaApi.hacerPrincipal('cuenta-1', 'clave'))).message).toBe(DEMASIADOS_INTENTOS)
    expect(irA).toBeUndefined()
  })

  it('un cierre que no existe es 404 aunque la clave esté mal, y tampoco cierra la sesión', async () => {
    servidor(404, { statusCode: 404, code: 'CIERRE_NO_ENCONTRADO', message: 'No encontramos ese cierre de caja' })
    const { cajaApi } = await import('./caja')

    expect((await fallo(cajaApi.reabrirCierre('no-existe', 'clave-mala', 'x'))).message).toBe(
      'No encontramos ese cierre de caja',
    )
    expect(irA).toBeUndefined()
  })

  it('409 de una clave equivocada tampoco la cierra', async () => {
    servidor(409, { statusCode: 409, code: 'CLAVE_INCORRECTA', message: 'La clave del administrador no es correcta' })
    const { cajaApi } = await import('./caja')

    const error = await fallo(cajaApi.eliminarCuenta('cuenta-1', 'clave-mala'))

    expect(error.message).toBe('La clave del administrador no es correcta')
    expect(almacen.get('gestio.accessToken')).toBe('access-de-hoy')
    expect(irA).toBeUndefined()
  })

  it('403 en lo fiscal: dice qué pasa y no la cierra', async () => {
    servidor(403, { statusCode: 403, message: 'Forbidden resource', error: 'Forbidden' })
    const { emisorApi } = await import('./emisor')

    const error = await fallo(emisorApi.get())

    expect(error.message).toBe('Tu usuario no tiene permiso para hacer esto. Pídele al administrador que te lo habilite.')
    expect(almacen.get('gestio.accessToken')).toBe('access-de-hoy')
    expect(irA).toBeUndefined()
  })

  it('400 CLAVE_INSEGURA al crear un usuario o al ponerle clave a otro: el motivo del servidor', async () => {
    const motivo = 'Esa clave es de las más usadas y se adivina en segundos. Elige otra.'
    servidor(400, { statusCode: 400, code: 'CLAVE_INSEGURA', message: motivo })
    const { usuariosApi } = await import('./usuarios')

    expect((await fallo(usuariosApi.crear({ username: 'maria', password: '12345678' }))).message).toBe(motivo)
    expect((await fallo(usuariosApi.cambiarPassword('u-2', 'maria2026'))).message).toBe(motivo)
    expect(irA).toBeUndefined()
  })

  it('el 401 sí la cierra, como siempre', async () => {
    servidor(401, { statusCode: 401, message: 'Unauthorized' })
    const { http } = await import('./client')

    await fallo(http.get('/ventas'))

    expect(almacen.get('gestio.accessToken')).toBeUndefined()
    expect(irA).toBe('/login')
  })
})

describe('las puertas sin sesión', () => {
  beforeEach(() => {
    conSesion()
    vi.resetModules()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('buscar la empresa con demasiadas consultas: pide esperar, no dice que no existe ni que no hay internet', async () => {
    servidor(429, { statusCode: 429, message: 'Demasiadas consultas seguidas. Espera un minuto.' })
    const { resolverEmpresa, SinConexionError } = await import('./config')
    const { DemasiadosIntentosError } = await import('./errores')

    const error = await fallo(resolverEmpresa('donclaudio'))

    expect(error).toBeInstanceOf(DemasiadosIntentosError)
    expect(error).not.toBeInstanceOf(SinConexionError)
    expect(error.message).toBe('Demasiadas consultas seguidas. Espera un minuto.')
  })

  it('el tope de Nest sin mensaje propio no sale en inglés', async () => {
    servidor(429, { statusCode: 429, message: 'ThrottlerException: Too Many Requests' })
    const { resolverEmpresa } = await import('./config')
    const { DEMASIADOS_INTENTOS } = await import('./errores')

    expect((await fallo(resolverEmpresa('donclaudio'))).message).toBe(DEMASIADOS_INTENTOS)
  })

  it('registrar el negocio con una clave que lleva su nombre: el motivo del servidor', async () => {
    servidor(400, { statusCode: 400, code: 'CLAVE_INSEGURA', message: 'La clave no puede llevar el nombre del negocio.' })
    const { registrarNegocio } = await import('./config')

    const error = await fallo(
      registrarNegocio({ nombre: 'Don Claudio', subdominio: 'donclaudio', rubro: 'minimarket', admin: { password: 'donclaudio1' } }),
    )

    expect(error.message).toBe('La clave no puede llevar el nombre del negocio.')
  })

  it('registrar el negocio con demasiados intentos', async () => {
    servidor(429, { statusCode: 429, message: 'ThrottlerException: Too Many Requests' })
    const { registrarNegocio } = await import('./config')
    const { DEMASIADOS_INTENTOS } = await import('./errores')

    const error = await fallo(
      registrarNegocio({ nombre: 'Don Claudio', subdominio: 'donclaudio', rubro: 'minimarket', admin: { password: 'x' } }),
    )

    expect(error.message).toBe(DEMASIADOS_INTENTOS)
  })

  it('poner la clave nueva desde el correo con una demasiado común: el motivo del servidor', async () => {
    servidor(400, { statusCode: 400, code: 'CLAVE_INSEGURA', message: 'Esa clave es de las más usadas. Elige otra.' })
    const { ponerClaveNueva } = await import('./recuperar-clave')

    expect((await fallo(ponerClaveNueva('token-del-correo', 'password'))).message).toBe(
      'Esa clave es de las más usadas. Elige otra.',
    )
  })

  it('pedir el enlace con una empresa que no puede ser una dirección: el motivo del servidor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('/tenants/por-subdominio/')
          ? respuesta(200, { id: 't-1', nombre: 'El Sol' })
          : respuesta(400, {
              statusCode: 400,
              message: ['Revisa la empresa: es la dirección corta del negocio, como "elsol"'],
              error: 'Bad Request',
            }),
      ),
    )
    const { pedirEnlaceDeRecuperacion } = await import('./recuperar-clave')

    expect((await fallo(pedirEnlaceDeRecuperacion('el', 'dueno@ejemplo.cl'))).message).toBe(
      'Revisa la empresa: es la dirección corta del negocio, como "elsol"',
    )
  })

  it('pedir el enlace demasiadas veces: el mensaje del servidor, no uno genérico', async () => {
    servidor(429, { statusCode: 429, mensaje: 'Ya pediste varios enlaces. Espera 10 minutos.' })
    const { pedirEnlaceDeRecuperacion } = await import('./recuperar-clave')

    expect((await fallo(pedirEnlaceDeRecuperacion('', 'dueno@ejemplo.cl'))).message).toBe(
      'Ya pediste varios enlaces. Espera 10 minutos.',
    )
  })
})

describe('cambiar la clave propia', () => {
  let almacen: Almacen

  beforeEach(() => {
    almacen = conSesion()
    vi.resetModules()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('guarda la sesión nueva, y el pedido siguiente ya va con ella', async () => {
    const tokens = servidor(200, { accessToken: 'access-nuevo', refreshToken: 'renovacion-nueva' })
    const { usuariosApi } = await import('./usuarios')
    const { http } = await import('./client')

    await expect(usuariosApi.cambiarMiPassword('vieja-1234', 'nueva-5678')).resolves.toEqual({
      otrasSesionesCerradas: true,
    })
    expect(almacen.get('gestio.accessToken')).toBe('access-nuevo')
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-nueva')
    // Es la misma persona en el mismo negocio y el mismo local.
    expect(almacen.get('gestio.tenant')).toBe('Minimarket Don Claudio')
    expect(almacen.get('gestio.sucursal')).toBe('local-1')

    await http.get('/ventas')
    expect(tokens.at(-1)).toBe('Bearer access-nuevo')
  })

  it('con el backend de antes, que no manda sesión, sigue con la que había', async () => {
    servidor(204)
    const { usuariosApi } = await import('./usuarios')

    await expect(usuariosApi.cambiarMiPassword('vieja-1234', 'nueva-5678')).resolves.toEqual({
      otrasSesionesCerradas: false,
    })
    expect(almacen.get('gestio.accessToken')).toBe('access-de-hoy')
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-de-hoy')
  })

  it('cinco claves actuales malas: 429 con el mensaje del servidor, y la sesión intacta', async () => {
    servidor(429, {
      statusCode: 429,
      code: 'DEMASIADOS_INTENTOS',
      message: 'Demasiados intentos fallidos. Espera 15 minutos o usa Olvidé mi clave.',
      reintentarEnSegundos: 900,
    })
    const { usuariosApi } = await import('./usuarios')

    const error = await fallo(usuariosApi.cambiarMiPassword('mala', 'nueva-larga-123'))

    expect(error.message).toBe('Demasiados intentos fallidos. Espera 15 minutos o usa Olvidé mi clave.')
    expect(almacen.get('gestio.accessToken')).toBe('access-de-hoy')
  })

  it('una clave demasiado común: el motivo del servidor y la sesión intacta', async () => {
    servidor(400, { statusCode: 400, code: 'CLAVE_INSEGURA', message: 'Esa clave lleva tu nombre de usuario. Elige otra.' })
    const { usuariosApi } = await import('./usuarios')

    const error = await fallo(usuariosApi.cambiarMiPassword('vieja-1234', 'maria2026'))

    expect(error.message).toBe('Esa clave lleva tu nombre de usuario. Elige otra.')
    expect(almacen.get('gestio.accessToken')).toBe('access-de-hoy')
  })
})

describe('no poder entrar', () => {
  beforeEach(() => vi.resetModules())

  it('429 con el tope por cuenta: el mensaje del servidor tal cual, sin el "un minuto" de antes', async () => {
    const { errorAlEntrar, DemasiadosIntentosError } = await import('./errores')
    const error = await errorAlEntrar(
      respuesta(429, {
        statusCode: 429,
        code: 'DEMASIADOS_INTENTOS',
        message: 'Demasiados intentos fallidos. Espera 15 minutos o usa Olvidé mi clave.',
        reintentarEnSegundos: 900,
      }),
      'Usuario o clave incorrectos',
    )
    expect(error).toBeInstanceOf(DemasiadosIntentosError)
    expect(error.message).toBe('Demasiados intentos fallidos. Espera 15 minutos o usa Olvidé mi clave.')
  })

  it('409 CORREO_SIN_CONFIRMAR al entrar con Google: el mensaje tal cual, que dice cómo destrabarlo', async () => {
    const { errorAlEntrar } = await import('./errores')
    const mensaje =
      'Tu correo todavía no está confirmado en HiGestio. Entra con tu usuario y contraseña, confirma el correo desde el aviso, y después vas a poder entrar con Google.'
    const error = await errorAlEntrar(
      respuesta(409, { statusCode: 409, code: 'CORREO_SIN_CONFIRMAR', message: mensaje }),
      'Esa cuenta de Google no tiene acceso a ningún negocio',
    )
    expect(error.message).toBe(mensaje)
  })

  it('la clave mala sigue diciendo lo mismo para todos, y el servidor caído no es la clave', async () => {
    const { errorAlEntrar, SinConexionError } = await import('./errores')
    const siFalla = 'Usuario o clave incorrectos'
    expect((await errorAlEntrar(respuesta(401, { message: 'Credenciales inválidas' }), siFalla)).message).toBe(siFalla)
    expect(await errorAlEntrar(respuesta(502), siFalla)).toBeInstanceOf(SinConexionError)
  })
})

describe('cambiar la clave propia con otros pedidos en vuelo', () => {
  let almacen: Almacen
  let irA: string | undefined
  let pestana: Map<string, string>

  /** Un pedido que el servidor contesta cuando el test lo dice. */
  interface Pedido {
    ruta: string
    token: string | undefined
    contestar: (r: Response) => void
  }

  function servidorEnPausa() {
    const pedidos: Pedido[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (url: string, init?: RequestInit) =>
          new Promise<Response>((contestar) => {
            const ruta = `${init?.method ?? 'GET'} ${new URL(url, 'http://local').pathname.replace(/^\/api/, '')}`
            pedidos.push({ ruta, token: (init?.headers as Record<string, string> | undefined)?.Authorization, contestar })
          }),
      ),
    )
    const llego = async (ruta: string, desde = 0): Promise<Pedido> => {
      for (let i = 0; i < 50; i++) {
        const p = pedidos.slice(desde).find((x) => x.ruta === ruta)
        if (p) return p
        await new Promise((r) => setTimeout(r, 0))
      }
      throw new Error(`no llegó ${ruta}; llegaron: ${pedidos.map((p) => p.ruta).join(', ')}`)
    }
    return { pedidos, llego }
  }

  const SESION_NUEVA = { accessToken: 'access-nuevo', refreshToken: 'renovacion-nueva' }

  beforeEach(() => {
    almacen = conSesion()
    irA = undefined
    pestana = new Map()
    vi.stubGlobal('window', {
      location: {
        set href(destino: string) {
          irA = destino
        },
      },
    })
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => pestana.get(k) ?? null,
      setItem: (k: string, v: string) => void pestana.set(k, v),
      removeItem: (k: string) => void pestana.delete(k),
    })
    vi.resetModules()
  })

  afterEach(() => vi.unstubAllGlobals())

  it('un pedido nuevo no sale mientras se cambia la clave, y sale con la sesión nueva', async () => {
    const { pedidos, llego } = servidorEnPausa()
    const { usuariosApi } = await import('./usuarios')
    const { http } = await import('./client')

    const cambio = usuariosApi.cambiarMiPassword('vieja-1234', 'nueva-larga-5678')
    const patch = await llego('PATCH /usuarios/mi-password')
    const ventas = http.get('/ventas')
    await new Promise((r) => setTimeout(r, 5))
    expect(pedidos.map((p) => p.ruta)).toEqual(['PATCH /usuarios/mi-password'])

    patch.contestar(respuesta(200, SESION_NUEVA))
    await cambio
    const get = await llego('GET /ventas')
    expect(get.token).toBe('Bearer access-nuevo')
    get.contestar(respuesta(200, []))
    await expect(ventas).resolves.toEqual([])
    expect(irA).toBeUndefined()
  })

  it('el que ya había salido con la sesión vieja y vuelve con 401 se repite con la nueva, sin renovar ni cerrar', async () => {
    const { pedidos, llego } = servidorEnPausa()
    const { usuariosApi } = await import('./usuarios')
    const { http } = await import('./client')

    const ventas = http.get('/ventas')
    const viejo = await llego('GET /ventas')
    expect(viejo.token).toBe('Bearer access-de-hoy')
    const cambio = usuariosApi.cambiarMiPassword('vieja-1234', 'nueva-larga-5678')
    const patch = await llego('PATCH /usuarios/mi-password')

    // El servidor ya cambió la clave: la sesión vieja no sirve.
    viejo.contestar(respuesta(401, { statusCode: 401, message: 'Tu clave cambió. Vuelve a entrar con la nueva.' }))
    await new Promise((r) => setTimeout(r, 5))
    patch.contestar(respuesta(200, SESION_NUEVA))
    await cambio

    const repetido = await llego('GET /ventas', 1)
    expect(repetido.token).toBe('Bearer access-nuevo')
    repetido.contestar(respuesta(200, ['venta']))
    await expect(ventas).resolves.toEqual(['venta'])
    expect(pedidos.some((p) => p.ruta === 'POST /auth/refresh')).toBe(false)
    expect(almacen.get('gestio.accessToken')).toBe('access-nuevo')
    expect(irA).toBeUndefined()
  })

  it('una renovación que salió con la sesión vieja y vuelve después no pisa la nueva', async () => {
    const { llego } = servidorEnPausa()
    const { usuariosApi } = await import('./usuarios')
    const { http } = await import('./client')

    const ventas = http.get('/ventas')
    ;(await llego('GET /ventas')).contestar(respuesta(401, { statusCode: 401, message: 'Unauthorized' }))
    const renovacion = await llego('POST /auth/refresh')
    const cambio = usuariosApi.cambiarMiPassword('vieja-1234', 'nueva-larga-5678')
    ;(await llego('PATCH /usuarios/mi-password')).contestar(respuesta(200, SESION_NUEVA))
    await cambio

    // Llega tarde, con tokens de antes del cambio.
    renovacion.contestar(respuesta(200, { accessToken: 'access-de-antes', refreshToken: 'renovacion-de-antes' }))
    const repetido = await llego('GET /ventas', 1)
    expect(repetido.token).toBe('Bearer access-nuevo')
    repetido.contestar(respuesta(200, []))
    await ventas
    expect(almacen.get('gestio.accessToken')).toBe('access-nuevo')
    expect(almacen.get('gestio.refreshToken')).toBe('renovacion-nueva')
    expect(irA).toBeUndefined()
  })

  it('en el OTRO equipo, la sesión se cierra y la pantalla de entrar dice que la clave cambió', async () => {
    const { llego } = servidorEnPausa()
    const { http } = await import('./client')
    const { tomarAvisoDeSesionCerrada } = await import('../lib/aviso-al-entrar')

    const ventas = http.get('/ventas')
    ;(await llego('GET /ventas')).contestar(
      respuesta(401, { statusCode: 401, message: 'Tu clave cambió. Vuelve a entrar con la nueva.' }),
    )
    ;(await llego('POST /auth/refresh')).contestar(
      respuesta(401, { statusCode: 401, message: 'Tu clave cambió. Vuelve a entrar con la nueva.' }),
    )
    await fallo(ventas)

    expect(irA).toBe('/login')
    expect(almacen.get('gestio.accessToken')).toBeUndefined()
    expect(tomarAvisoDeSesionCerrada()).toBe('Tu clave cambió. Vuelve a entrar con la nueva.')
  })
})

describe('los archivos bajados no corren nada', () => {
  beforeEach(() => vi.resetModules())

  it('el PDF sale como PDF aunque el servidor diga otra cosa', async () => {
    const { blobInofensivo } = await import('./client')
    expect(blobInofensivo(new Blob(['<script>'], { type: 'text/html' }), 'application/pdf').type).toBe('application/pdf')
  })

  it('una foto queda como foto; HTML o SVG quedan como datos sueltos', async () => {
    const { blobInofensivo } = await import('./client')
    expect(blobInofensivo(new Blob(['x'], { type: 'image/jpeg' })).type).toBe('image/jpeg')
    expect(blobInofensivo(new Blob(['x'], { type: 'image/png' })).type).toBe('image/png')
    expect(blobInofensivo(new Blob(['<svg onload=alert(1)>'], { type: 'image/svg+xml' })).type).toBe(
      'application/octet-stream',
    )
    expect(blobInofensivo(new Blob(['<script>'], { type: 'text/html' })).type).toBe('application/octet-stream')
  })
})
