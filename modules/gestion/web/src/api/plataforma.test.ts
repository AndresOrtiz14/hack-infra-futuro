import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL PAGO A MANO DE LA CONSOLA NO SE ANOTA DOS VECES.
 *
 * El backend es idempotente por `referencia`: la misma referencia dos veces
 * anota un solo pago y la segunda contesta `ya_estaba`. Esto prueba el lado de
 * la pantalla, que es el que puede romperlo: que un mismo intento mande SIEMPRE
 * la misma referencia (doble clic, reintento después de un corte) y que abrir el
 * diálogo de nuevo sea otro intento. Con un servidor simulado que se comporta
 * como el de verdad.
 */
const almacen = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => almacen.get(k) ?? null,
  setItem: (k: string, v: string) => void almacen.set(k, v),
  removeItem: (k: string) => void almacen.delete(k),
})

interface PedidoDePago {
  url: string
  cuerpo: Record<string, unknown>
}

/**
 * Un servidor que anota pagos y reconoce el repetido como el de verdad: por el
 * medio (que en el pago a mano es el proveedor) JUNTO con la referencia.
 *
 * Con `perderLaPrimeraRespuesta`, el primer pago se anota pero la respuesta no
 * llega (el wifi se corta a la vuelta): la pantalla ve un error y reintenta.
 */
function servidorDePagos(opciones: { perderLaPrimeraRespuesta?: boolean } = {}) {
  const pedidos: PedidoDePago[] = []
  const anotadas = new Set<string>()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const cuerpo = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      pedidos.push({ url, cuerpo })
      const clave = `${String(cuerpo.medio)}:${String(cuerpo.referencia)}`
      const yaEstaba = anotadas.has(clave)
      anotadas.add(clave)
      if (opciones.perderLaPrimeraRespuesta && pedidos.length === 1) throw new TypeError('Failed to fetch')
      return {
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            resultado: yaEstaba ? 'ya_estaba' : 'registrado',
            pagoId: `pago-${anotadas.size}`,
            tenantId: 'negocio-1',
            plan: cuerpo.plan,
            estado: 'activo',
            pagadoHasta: '2026-11-15T03:00:00.000Z',
            periodoDesde: '2026-09-15T03:00:00.000Z',
            periodoHasta: '2026-11-15T03:00:00.000Z',
          }),
      } as unknown as Response
    }),
  )
  return pedidos
}

const PAGO = { plan: 'inicio', meses: 2, monto: 119980, medio: 'transferencia' } as const

describe('registrar un pago a mano', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    vi.resetModules()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
  })

  it('UN DOBLE CLIC MANDA LA MISMA REFERENCIA, y el segundo vuelve como ya anotado', async () => {
    const pedidos = servidorDePagos()
    const { nuevoIntentoDePago } = await import('./plataforma')

    // El diálogo se abre una vez: un intento.
    const intento = nuevoIntentoDePago()
    const primero = await intento.registrar('negocio-1', PAGO)
    const segundo = await intento.registrar('negocio-1', PAGO)

    expect(pedidos).toHaveLength(2)
    expect(pedidos[0].url).toContain('/plataforma/negocios/negocio-1/pagos')
    expect(pedidos[0].cuerpo.referencia).toBe(intento.referencia)
    expect(pedidos[1].cuerpo.referencia).toBe(intento.referencia)
    expect(primero.resultado).toBe('registrado')
    expect(segundo.resultado).toBe('ya_estaba')
  })

  it('EL REINTENTO MANDA EXACTAMENTE LO PRIMERO QUE SE ENVIÓ, aunque en la pantalla hayan cambiado el medio', async () => {
    // El primer envío se anota, pero la respuesta se pierde.
    const pedidos = servidorDePagos({ perderLaPrimeraRespuesta: true })
    const { nuevoIntentoDePago } = await import('./plataforma')
    const intento = nuevoIntentoDePago()

    await expect(intento.registrar('negocio-1', PAGO)).rejects.toThrow()
    // Antes de reintentar, alguien cambia el medio, el monto y hasta el negocio.
    const reintento = await intento.registrar('negocio-2', { ...PAGO, medio: 'efectivo', monto: 0, nota: 'otra' })

    expect(pedidos).toHaveLength(2)
    expect(pedidos[1].url).toBe(pedidos[0].url)
    expect(pedidos[1].cuerpo).toEqual(pedidos[0].cuerpo)
    // Un solo pago anotado: el servidor lo reconoce.
    expect(reintento.resultado).toBe('ya_estaba')
  })

  it('lo enviado queda a la vista para la pantalla, y no cambia con el reintento', async () => {
    servidorDePagos()
    const { nuevoIntentoDePago } = await import('./plataforma')
    const intento = nuevoIntentoDePago()

    expect(intento.enviado).toBeNull()
    await intento.registrar('negocio-1', PAGO)
    await intento.registrar('negocio-1', { ...PAGO, medio: 'otro' })

    expect(intento.enviado).toEqual({ negocioId: 'negocio-1', pago: PAGO })
  })

  it('la referencia nace una vez por intento, no por clic', async () => {
    servidorDePagos()
    const { nuevoIntentoDePago } = await import('./plataforma')
    const generar = vi.fn(() => 'referencia-del-intento-1')

    const intento = nuevoIntentoDePago(generar)
    await intento.registrar('negocio-1', PAGO)
    await intento.registrar('negocio-1', PAGO)
    await intento.registrar('negocio-1', PAGO)

    expect(generar).toHaveBeenCalledTimes(1)
  })

  it('abrir el diálogo otra vez es otro intento, con otra referencia', async () => {
    const pedidos = servidorDePagos()
    const { nuevoIntentoDePago } = await import('./plataforma')

    await nuevoIntentoDePago().registrar('negocio-1', PAGO)
    await nuevoIntentoDePago().registrar('negocio-1', PAGO)

    expect(pedidos[0].cuerpo.referencia).not.toBe(pedidos[1].cuerpo.referencia)
  })

  it('la referencia cabe en lo que acepta el backend (8 a 100), también sin crypto.randomUUID', async () => {
    const { nuevoIntentoDePago } = await import('./plataforma')
    const conUuid = nuevoIntentoDePago().referencia
    vi.stubGlobal('crypto', {})
    const sinUuid = nuevoIntentoDePago().referencia
    for (const referencia of [conUuid, sinUuid]) {
      expect(referencia.length).toBeGreaterThanOrEqual(8)
      expect(referencia.length).toBeLessThanOrEqual(100)
    }
  })

  it('un pago de $0 viaja como 0, con su nota', async () => {
    const pedidos = servidorDePagos()
    const { nuevoIntentoDePago } = await import('./plataforma')

    await nuevoIntentoDePago().registrar('negocio-1', { ...PAGO, monto: 0, nota: 'Días de cortesía' })

    expect(pedidos[0].cuerpo).toMatchObject({ monto: 0, nota: 'Días de cortesía' })
  })
})

describe('quién es plataforma', () => {
  it('solo cuando el backend dice plataforma: true', async () => {
    const { esDeLaPlataforma } = await import('./plataforma')
    expect(esDeLaPlataforma({ usuarioId: 'u1', plataforma: true })).toBe(true)
    expect(esDeLaPlataforma({ usuarioId: 'u1', plataforma: false })).toBe(false)
    expect(esDeLaPlataforma({ usuarioId: 'u1' })).toBe(false)
    expect(esDeLaPlataforma(undefined)).toBe(false)
  })
})
