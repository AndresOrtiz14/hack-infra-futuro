import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL CONTRATO DEL COBRO CON LA MÁQUINA, contra un servidor simulado.
 *
 * Lo que importa probar acá: que el front nunca manda un monto, que cada ruta es
 * la de §13.3, que los códigos de las reglas llegan hasta la pantalla, y que un
 * backend sin el cobro integrado (404) no rompe nada.
 */

const almacen = new Map<string, string>()

interface Pedido {
  url: string
  metodo: string
  cuerpo: unknown
}

type Respuesta = { status: number; cuerpo?: unknown } | 'sin-conexion'

/** Contesta en orden lo que se le da, y anota lo que le pidieron. */
function servidor(respuestas: Respuesta[]): Pedido[] {
  const pedidos: Pedido[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      pedidos.push({ url, metodo: init?.method ?? 'GET', cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined })
      const r = respuestas.shift() ?? { status: 404, cuerpo: { statusCode: 404, message: `Cannot GET ${url}` } }
      if (r === 'sin-conexion') throw new TypeError('Failed to fetch')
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

const cobroDelServidor = {
  id: '6f1c2a3b-0000-4000-8000-000000000001',
  estado: 'en_terminal',
  monto: 12990,
  terminal: { id: 'maquina-1', nombre: 'Caja 1' },
  dondeCancelar: 'en_la_maquina',
  venta: { id: 'venta-1', estado: 'borrador', tipoDocumento: 'boleta' },
}

describe('cobroIntegradoApi', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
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

  it('manda la venta a la máquina con el id y la máquina, SIN monto: el monto lo pone el servidor', async () => {
    const pedidos = servidor([{ status: 201, cuerpo: cobroDelServidor }])
    const { cobroIntegradoApi } = await import('./cobro-integrado')

    const cobro = await cobroIntegradoApi.cobrar({ id: cobroDelServidor.id, ventaId: 'venta-1', terminalId: 'maquina-1' })

    expect(pedidos).toEqual([
      {
        url: '/api/pagos-pos/cobros',
        metodo: 'POST',
        cuerpo: { id: cobroDelServidor.id, ventaId: 'venta-1', terminalId: 'maquina-1' },
      },
    ])
    expect(cobro).toMatchObject({ id: cobroDelServidor.id, estado: 'en_terminal', monto: 12990, dondeCancelar: 'en_la_maquina' })
  })

  it('consulta, cancela, revisa y lista los abiertos en las rutas de §13.3', async () => {
    const pedidos = servidor([
      { status: 200, cuerpo: cobroDelServidor },
      { status: 200, cuerpo: { ...cobroDelServidor, estado: 'cancelado' } },
      { status: 200, cuerpo: { ...cobroDelServidor, estado: 'aprobado' } },
      { status: 200, cuerpo: [cobroDelServidor] },
    ])
    const { cobroIntegradoApi } = await import('./cobro-integrado')
    const id = cobroDelServidor.id

    await cobroIntegradoApi.consultar(id)
    await cobroIntegradoApi.cancelar(id)
    await cobroIntegradoApi.revisar(id)
    const abiertos = await cobroIntegradoApi.abiertos('maquina 1')

    expect(pedidos.map((p) => `${p.metodo} ${p.url}`)).toEqual([
      `GET /api/pagos-pos/cobros/${id}`,
      `PATCH /api/pagos-pos/cobros/${id}/cancelar`,
      `POST /api/pagos-pos/cobros/${id}/revisar`,
      'GET /api/pagos-pos/cobros/abiertos?terminalId=maquina%201',
    ])
    expect(abiertos.map((c) => c.id)).toEqual([id])
  })

  it('409 CANCELAR_EN_LA_MAQUINA llega con su código, y el mensaje sigue siendo el del servidor', async () => {
    servidor([
      { status: 409, cuerpo: { statusCode: 409, code: 'CANCELAR_EN_LA_MAQUINA', message: 'Ya está en la máquina: cancélalo ahí' } },
    ])
    const { cobroIntegradoApi, codigoDelError, statusDelError } = await import('./cobro-integrado')

    const error = await cobroIntegradoApi.cancelar('i1').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('Ya está en la máquina: cancélalo ahí')
    expect(codigoDelError(error)).toBe('CANCELAR_EN_LA_MAQUINA')
    expect(statusDelError(error)).toBe(409)
  })

  it('409 YA_HAY_UN_COBRO_EN_CURSO trae el id del cobro vivo', async () => {
    servidor([
      { status: 409, cuerpo: { statusCode: 409, code: 'YA_HAY_UN_COBRO_EN_CURSO', message: 'Ya hay un cobro en curso', intentoId: 'el-vivo' } },
      { status: 409, cuerpo: { statusCode: 409, code: 'YA_HAY_UN_COBRO_EN_CURSO', message: 'Ya hay un cobro en curso', datos: { id: 'el-vivo-2' } } },
    ])
    const { cobroIntegradoApi, cobroVivoDelError } = await import('./cobro-integrado')
    const pedido = { id: 'nuevo', ventaId: 'venta-1', terminalId: 'maquina-1' }

    expect(cobroVivoDelError(await cobroIntegradoApi.cobrar(pedido).catch((e: unknown) => e))).toBe('el-vivo')
    expect(cobroVivoDelError(await cobroIntegradoApi.cobrar(pedido).catch((e: unknown) => e))).toBe('el-vivo-2')
  })

  it('SIN EL BACKEND DEL COBRO INTEGRADO (404) no hay máquinas que ofrecer', async () => {
    servidor([{ status: 404, cuerpo: { statusCode: 404, message: 'Cannot GET /api/pagos-pos/terminales', error: 'Not Found' } }])
    const { cobroIntegradoApi, statusDelError, codigoDelError } = await import('./cobro-integrado')

    const error = await cobroIntegradoApi.maquinas().catch((e: unknown) => e)

    // El hook convierte cualquier falla de esta lista en "ninguna máquina", y sin máquina se cobra como hoy.
    expect(statusDelError(error)).toBe(404)
    expect(codigoDelError(error)).toBeNull()
  })

  it('sin conexión no hay status: no es un rechazo, es no saber', async () => {
    servidor(['sin-conexion'])
    const { cobroIntegradoApi, statusDelError } = await import('./cobro-integrado')

    const error = await cobroIntegradoApi.consultar('i1').catch((e: unknown) => e)

    expect(statusDelError(error)).toBeNull()
    expect((error as Error).message).toBe('No pudimos conectarnos. Revisa tu conexión y vuelve a intentar.')
  })

  it('un error sin mensaje del servidor dice lo mismo que antes', async () => {
    servidor([{ status: 403, cuerpo: {} }])
    const { cobroIntegradoApi } = await import('./cobro-integrado')

    const error = await cobroIntegradoApi.maquinas().catch((e: unknown) => e)

    expect((error as Error).message).toBe('Tu usuario no tiene permiso para hacer esto. Pídele al administrador que te lo habilite.')
  })
})

describe('leerCobro', () => {
  it('sin id o con un estado que no existe no es un cobro: la pantalla vuelve a preguntar', async () => {
    const { leerCobro } = await import('./cobro-integrado')
    expect(leerCobro(null)).toBeNull()
    expect(leerCobro({ estado: 'aprobado' })).toBeNull()
    expect(leerCobro({ id: 'i1', estado: 'pagado' })).toBeNull()
    expect(leerCobro([{ id: 'i1', estado: 'aprobado' }])).toBeNull()
  })

  it('arma la tarjeta, la autorización y la venta, y lo que no vino queda en null', async () => {
    const { leerCobro } = await import('./cobro-integrado')
    expect(
      leerCobro({
        id: 'i1',
        estado: 'aprobado',
        monto: 12990,
        terminal: { id: 'm1', nombre: 'Caja 1' },
        motivo: null,
        dondeCancelar: null,
        tarjeta: { marca: 'Visa', ultimos4: 4242, tipo: 'debito' },
        autorizacion: '123456',
        venta: { id: 'v1', estado: 'emitida', tipoDocumento: 'boleta', folio: 90063 },
      }),
    ).toEqual({
      id: 'i1',
      estado: 'aprobado',
      monto: 12990,
      terminal: { id: 'm1', nombre: 'Caja 1' },
      motivo: null,
      codigo: null,
      dondeCancelar: null,
      tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
      autorizacion: '123456',
      venta: { id: 'v1', estado: 'emitida', tipoDocumento: 'boleta', folio: 90063 },
    })
  })

  it('entiende los nombres de la API anterior (motivoRechazo, ventaId, terminalId, montoPesos)', async () => {
    const { leerCobro } = await import('./cobro-integrado')
    expect(
      leerCobro({ id: 'i1', estado: 'rechazado', montoPesos: 5000, terminalId: 'm1', ventaId: 'v1', motivoRechazo: 'Fondos insuficientes' }),
    ).toMatchObject({
      monto: 5000,
      terminal: { id: 'm1', nombre: '' },
      motivo: 'Fondos insuficientes',
      venta: { id: 'v1', estado: null, tipoDocumento: null, folio: null },
    })
  })

  it('lee el código del motivo con cualquiera de los tres nombres razonables', async () => {
    const { leerCobro } = await import('./cobro-integrado')
    expect(leerCobro({ id: 'i1', estado: 'rechazado', codigo: 'MAQUINA_CON_COBRO_PENDIENTE' })?.codigo).toBe(
      'MAQUINA_CON_COBRO_PENDIENTE',
    )
    expect(leerCobro({ id: 'i1', estado: 'rechazado', codigoMotivo: 'MAQUINA_CON_COBRO_PENDIENTE' })?.codigo).toBe(
      'MAQUINA_CON_COBRO_PENDIENTE',
    )
    expect(leerCobro({ id: 'i1', estado: 'rechazado', motivoCodigo: 'MAQUINA_CON_COBRO_PENDIENTE' })?.codigo).toBe(
      'MAQUINA_CON_COBRO_PENDIENTE',
    )
    // Mientras el backend no lo mande, la pantalla se guía por el motivo.
    expect(leerCobro({ id: 'i1', estado: 'rechazado' })?.codigo).toBeNull()
  })

  it('una autorización que no es texto (la API anterior mandaba un objeto) no se imprime', async () => {
    const { leerCobro } = await import('./cobro-integrado')
    expect(leerCobro({ id: 'i1', estado: 'aprobado', autorizacion: { codigo: 'x' } })?.autorizacion).toBeNull()
  })
})

describe('leerMaquina', () => {
  it('una máquina de la API anterior queda sin local, y así no se ofrece', async () => {
    const { leerMaquina } = await import('./cobro-integrado')
    expect(leerMaquina({ id: 'm1', nombre: 'Caja', proveedor: 'tuu', serial: 'S1', activa: true, conCredencial: true })).toEqual({
      id: 'm1',
      nombre: 'Caja',
      proveedor: 'tuu',
      serial: 'S1',
      conexionId: null,
      sucursalId: null,
      cuentaId: null,
      activa: true,
    })
    expect(leerMaquina({ nombre: 'sin id' })).toBeNull()
  })
})
