/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL SERVIDOR FRENA EL CIERRE CON VENTAS DEL TURNO SIN COBRO (02-12-2026),
 * contra un servidor simulado.
 *
 * La bandeja de la pantalla puede no haberse enterado de una venta; el
 * servidor sí, y contesta 409 `HAY_VENTAS_SIN_COBRO`. La cajera ve el mensaje
 * y no puede seguir; el administrador ve "Cerrar igual (...)", que repite el
 * cierre con `cerrarConVentasSinCobro`.
 */

const almacen = new Map<string, string>()
const pedidos: { url: string; cuerpo: Record<string, unknown> | null }[] = []
const recargas = vi.fn()

vi.mock('./ventas-sin-cobro', async (original) => ({
  ...(await original<typeof import('./ventas-sin-cobro')>()),
  avisarQueCambioLaBandeja: () => recargas(),
}))

function servidor(status: number, cuerpo: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      pedidos.push({ url, cuerpo: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null })
      const texto = JSON.stringify(cuerpo)
      return {
        ok: status < 400,
        status,
        text: async () => texto,
        json: async () => JSON.parse(texto),
      } as unknown as Response
    }),
  )
}

const FRENO = {
  statusCode: 409,
  code: 'HAY_VENTAS_SIN_COBRO',
  message: 'Hay 2 ventas de este turno sin cobro, por $6.290. Cóbralas o anúlalas antes de cerrar la caja.',
  cantidad: 2,
  pendiente: 6290,
  puedeCerrarIgual: true,
}

async function cerrarYAtrapar(cerrarConVentasSinCobro?: boolean): Promise<unknown> {
  const { cajaApi } = await import('../api/caja')
  return cajaApi
    .cerrarCaja('turno-1', 50000, undefined, undefined, cerrarConVentasSinCobro === undefined ? {} : { cerrarConVentasSinCobro })
    .then(() => null, (e: unknown) => e)
}

describe('el cierre que el servidor frena por ventas sin cobro', () => {
  beforeEach(() => {
    almacen.clear()
    pedidos.length = 0
    recargas.mockReset()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.refreshToken', 'renovacion')
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.stubGlobal('window', { location: { href: '' } })
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('el administrador recibe el mensaje, cuántas, por cuánto y que puede cerrar igual', async () => {
    servidor(409, FRENO)
    const { ventasSinCobroAlCerrar } = await import('./cerrar-con-ventas-sin-cobro')

    const sinCobro = ventasSinCobroAlCerrar(await cerrarYAtrapar())

    expect(sinCobro).toEqual({ mensaje: FRENO.message, cantidad: 2, pendiente: 6290, puedeCerrarIgual: true })
  })

  it('a la cajera no se le ofrece cerrar igual: solo el mensaje', async () => {
    const mensaje = 'Hay una venta de este turno sin cobro, por $3.290. Cóbralas o anúlalas antes de cerrar la caja. Si hay que cerrar igual, lo puede hacer un administrador.'
    servidor(409, { ...FRENO, message: mensaje, cantidad: 1, pendiente: 3290, puedeCerrarIgual: false })
    const { ventasSinCobroAlCerrar } = await import('./cerrar-con-ventas-sin-cobro')
    const { CerrarIgualConVentasSinCobro } = await import('../components/CobrosPendientes')

    const sinCobro = ventasSinCobroAlCerrar(await cerrarYAtrapar())

    expect(sinCobro?.mensaje).toBe(mensaje)
    expect(sinCobro?.puedeCerrarIgual).toBe(false)
    const html = renderToStaticMarkup(createElement(CerrarIgualConVentasSinCobro, { sinCobro, cerrando: false, onCerrarIgual: () => {} }))
    expect(html).toBe('')
  })

  it('el administrador ve el botón con cuántas y por cuánto', async () => {
    servidor(409, FRENO)
    const { ventasSinCobroAlCerrar } = await import('./cerrar-con-ventas-sin-cobro')
    const { CerrarIgualConVentasSinCobro } = await import('../components/CobrosPendientes')

    const sinCobro = ventasSinCobroAlCerrar(await cerrarYAtrapar())
    const html = renderToStaticMarkup(createElement(CerrarIgualConVentasSinCobro, { sinCobro, cerrando: false, onCerrarIgual: () => {} }))

    expect(html).toContain('Cerrar igual (quedan 2 ventas sin cobro por $6.290)')
    expect(html).toContain('Cóbralas o anúlalas antes de cerrar la caja.')
  })

  it('cerrar igual repite el cierre con la marca; el cierre de siempre no la lleva', async () => {
    servidor(200, { descuadre: 0, enCajon: 50000, contado: 50000, lineas: [], sinVoucher: false, cerradaConVentasSinCobro: { cantidad: 2, pendiente: 6290 } })

    await cerrarYAtrapar()
    await cerrarYAtrapar(true)

    expect(pedidos[0].url).toContain('/cierre-caja/turno-1/cerrar')
    expect(pedidos[0].cuerpo).not.toHaveProperty('cerrarConVentasSinCobro')
    expect(pedidos[1].cuerpo).toMatchObject({ contado: 50000, cerrarConVentasSinCobro: true })
  })

  it('otro rechazo del cierre no es el freno, y el freno pone al día la bandeja', async () => {
    const { alFrenarElServidor } = await import('./cerrar-con-ventas-sin-cobro')
    const anotado: unknown[] = []

    servidor(409, { statusCode: 409, code: 'CIERRE_YA_CERRADO', message: 'Esa caja ya se cerró.' })
    alFrenarElServidor(await cerrarYAtrapar(), (s) => anotado.push(s))
    servidor(409, FRENO)
    alFrenarElServidor(await cerrarYAtrapar(), (s) => anotado.push(s))

    expect(anotado[0]).toBeNull()
    expect(anotado[1]).toMatchObject({ cantidad: 2, puedeCerrarIgual: true })
    expect(recargas).toHaveBeenCalledTimes(1)
  })

  it('una venta sola se dice en singular', async () => {
    const { textoDeCerrarIgual } = await import('./cerrar-con-ventas-sin-cobro')
    expect(textoDeCerrarIgual({ cantidad: 1, pendiente: 3290 })).toBe('Cerrar igual (queda 1 venta sin cobro por $3.290)')
  })
})

/**
 * Las tres pantallas de cierre manejan el 409. Sin DOM en los tests, se lee el
 * código de cada una (como en `cierre-con-la-bandeja-al-dia.test.ts`).
 */
const PANTALLAS = ['../pages/Caja.tsx', '../pages/CajaSimple.tsx', '../caja-instalada/pages/Cerrar.tsx']

describe('las tres pantallas de cierre manejan el freno del servidor', () => {
  for (const pantalla of PANTALLAS) {
    it(`${pantalla.split('/').pop()} anota el freno y ofrece cerrar igual con la marca`, () => {
      const codigo = readFileSync(fileURLToPath(new URL(pantalla, import.meta.url)), 'utf8')
      expect(codigo).toContain('alFrenarElServidor(err, setSinCobro)')
      expect(codigo).toContain('<CerrarIgualConVentasSinCobro sinCobro={sinCobro}')
      expect(codigo).toContain('cerrarConVentasSinCobro: true')
    })
  }
})
