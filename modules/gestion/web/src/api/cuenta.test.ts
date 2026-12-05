import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * PEDIR DE NUEVO LA CONFIRMACIÓN DEL CORREO, contra un servidor de mentira.
 *
 * Lo que importa es que el código del error llegue hasta el aviso: los dos 409
 * (`CORREO_YA_CONFIRMADO` y `CORREO_NO_CONFIGURADO`) piden cosas distintas, y
 * el cliente común los convertiría en un texto.
 */

/** Un almacenamiento con una sesión puesta. */
function conSesion() {
  const guardado = new Map<string, string>([
    ['gestio.accessToken', 'token-viejo'],
    ['gestio.refreshToken', 'token-para-renovar'],
  ])
  vi.stubGlobal('localStorage', {
    getItem: (clave: string) => guardado.get(clave) ?? null,
    setItem: (clave: string, valor: string) => void guardado.set(clave, valor),
    removeItem: (clave: string) => void guardado.delete(clave),
  })
}

/**
 * Un servidor que contesta por ruta ("POST /auth/refresh"), en orden, lo que
 * se le da. Guarda qué le pidieron y con qué token.
 */
function unServidor(rutas: Record<string, Response[]>) {
  const pedidos: Array<{ ruta: string; token: string | undefined }> = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const ruta = `${init?.method ?? 'GET'} ${new URL(url, 'http://local').pathname.replace(/^\/api/, '')}`
    pedidos.push({ ruta, token: (init?.headers as Record<string, string> | undefined)?.Authorization })
    const siguiente = rutas[ruta]?.shift()
    if (siguiente === undefined) throw new Error(`el servidor no esperaba ${ruta}`)
    return siguiente
  })
  return pedidos
}

const json = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

describe('cuentaApi.reenviarConfirmacion', () => {
  beforeEach(() => {
    vi.resetModules()
    conSesion()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('manda el pedido con la sesión, y un 204 vuelve sin cuerpo', async () => {
    const pedidos = unServidor({ 'POST /auth/reenviar-confirmacion': [new Response(null, { status: 204 })] })
    const { cuentaApi } = await import('./cuenta')

    expect(await cuentaApi.reenviarConfirmacion()).toEqual({ status: 204, cuerpo: null })
    expect(pedidos).toEqual([{ ruta: 'POST /auth/reenviar-confirmacion', token: 'Bearer token-viejo' }])
  })

  it('un 409 CORREO_NO_CONFIGURADO llega con su código, sin lanzar', async () => {
    unServidor({
      'POST /auth/reenviar-confirmacion': [
        json(409, { statusCode: 409, code: 'CORREO_NO_CONFIGURADO', message: 'Sin servicio de correo' }),
      ],
    })
    const { cuentaApi } = await import('./cuenta')
    const { leerRespuestaDelReenvio } = await import('../lib/correo-sin-confirmar')

    const { status, cuerpo } = await cuentaApi.reenviarConfirmacion()

    expect(status).toBe(409)
    expect(leerRespuestaDelReenvio(status, cuerpo)).toEqual({ tipo: 'el-sistema-no-manda-correos' })
  })

  it('con la sesión vencida la renueva y lo intenta UNA vez más, con el token nuevo', async () => {
    const pedidos = unServidor({
      // El primero no pasa: el token venció y no se mandó nada.
      'POST /auth/reenviar-confirmacion': [new Response(null, { status: 401 }), new Response(null, { status: 204 })],
      // El cliente común descubre lo mismo al preguntar quién soy, y renueva.
      'GET /auth/me': [
        new Response(null, { status: 401 }),
        json(200, { usuarioId: 'u1', tenantId: 't1', esAdmin: true, modulos: [] }),
      ],
      'POST /auth/refresh': [json(200, { accessToken: 'token-nuevo' })],
    })
    const { cuentaApi } = await import('./cuenta')

    expect((await cuentaApi.reenviarConfirmacion()).status).toBe(204)

    const reenvios = pedidos.filter((p) => p.ruta === 'POST /auth/reenviar-confirmacion')
    expect(reenvios.map((p) => p.token)).toEqual(['Bearer token-viejo', 'Bearer token-nuevo'])
  })
})
