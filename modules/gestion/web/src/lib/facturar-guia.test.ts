import { describe, expect, it, vi } from 'vitest'
import { RespuestaConError } from '../api/errores'
import type { CrearVentaInput } from '../api/ventas'
import { facturarGuia, ventaQueYaFacturaLaGuia, type PasosParaFacturar } from './facturar-guia'

const VENTA: CrearVentaInput = {
  tipoDocumento: 'factura',
  clienteId: 'cliente-1',
  fecha: '2026-11-29T12:00:00.000Z',
  formaPago: 'contado',
  lineas: [],
  remitoOrigenId: 'guia-1',
}

/** Un servidor de mentira que lleva la cuenta de las ventas que se crean y las emitidas. */
function servidor() {
  const ventas = new Map<string, string>() // clave → id
  const emitidas = new Set<string>()
  let marcarFalla = 0
  const pasos: PasosParaFacturar = {
    crearVenta: vi.fn(async (v: CrearVentaInput) => {
      const clave = v.claveIdempotencia ?? `sin-clave-${ventas.size}`
      if (!ventas.has(clave)) ventas.set(clave, `venta-${ventas.size + 1}`)
      return { id: ventas.get(clave)! }
    }),
    emitirVenta: vi.fn(async (id: string) => {
      emitidas.add(id)
    }),
    marcarGuia: vi.fn(async () => {
      if (marcarFalla > 0) {
        marcarFalla--
        throw new Error('Se cortó la conexión')
      }
    }),
  }
  return { pasos, ventas, emitidas, fallarAlMarcar: (veces: number) => (marcarFalla = veces) }
}

/**
 * #56 (revisión del 28-11-2026): facturar son tres pasos sin clave de intento.
 * Si fallaba el tercero, la guía seguía "por facturar" y el reintento emitía
 * una segunda factura al mismo cliente.
 */
describe('facturar una guía no sale doble', () => {
  it('si falla marcar la guía, el reintento termina la MISMA venta y no crea otra', async () => {
    const s = servidor()
    s.fallarAlMarcar(1)
    let creada: string | null = null
    const intento = () =>
      facturarGuia(s.pasos, {
        remitoId: 'guia-1',
        venta: VENTA,
        clave: 'intento-1',
        ventaYaCreada: creada,
        alTenerVenta: (id) => (creada = id),
      })

    await expect(intento()).rejects.toThrow('Se cortó la conexión')
    const { ventaId } = await intento()

    expect(s.ventas.size).toBe(1)
    expect(s.pasos.crearVenta).toHaveBeenCalledTimes(1)
    expect(ventaId).toBe('venta-1')
    expect(s.pasos.marcarGuia).toHaveBeenLastCalledWith('guia-1', 'venta-1')
  })

  it('la venta va con la clave del intento', async () => {
    const s = servidor()
    await facturarGuia(s.pasos, { remitoId: 'guia-1', venta: VENTA, clave: 'intento-1', ventaYaCreada: null, alTenerVenta: () => {} })

    expect(s.pasos.crearVenta).toHaveBeenCalledWith(expect.objectContaining({ claveIdempotencia: 'intento-1', remitoOrigenId: 'guia-1' }))
  })

  it('si la guía ya tenía su venta, retoma esa: la emite y marca la guía, sin crear otra', async () => {
    const s = servidor()
    s.pasos.crearVenta = vi.fn(async () => {
      throw new RespuestaConError('Esta guía ya tiene su venta.', 409, { code: 'LA_GUIA_YA_TIENE_VENTA', ventaId: 'la-de-antes' })
    })
    const avisada: string[] = []

    const resultado = await facturarGuia(s.pasos, {
      remitoId: 'guia-1',
      venta: VENTA,
      clave: 'intento-2',
      ventaYaCreada: null,
      alTenerVenta: (id) => avisada.push(id),
    })

    expect(resultado).toEqual({ ventaId: 'la-de-antes', retomada: true })
    expect(avisada).toEqual(['la-de-antes'])
    expect(s.emitidas.has('la-de-antes')).toBe(true)
    expect(s.pasos.marcarGuia).toHaveBeenCalledWith('guia-1', 'la-de-antes')
  })

  it('cualquier otro rechazo al crear se muestra tal cual y no sigue', async () => {
    const s = servidor()
    s.pasos.crearVenta = vi.fn(async () => {
      throw new RespuestaConError('Los precios no son los de la guía', 409, { code: 'LA_VENTA_NO_CALZA_CON_LA_GUIA' })
    })

    await expect(
      facturarGuia(s.pasos, { remitoId: 'guia-1', venta: VENTA, clave: 'intento-1', ventaYaCreada: null, alTenerVenta: () => {} }),
    ).rejects.toThrow('Los precios no son los de la guía')
    expect(s.pasos.emitirVenta).not.toHaveBeenCalled()
    expect(s.pasos.marcarGuia).not.toHaveBeenCalled()
  })

  it('el id de la venta que ya existe solo se lee del rechazo que lo trae', () => {
    expect(ventaQueYaFacturaLaGuia(new RespuestaConError('x', 409, { code: 'LA_GUIA_YA_TIENE_VENTA', ventaId: 'v' }))).toBe('v')
    expect(ventaQueYaFacturaLaGuia(new RespuestaConError('x', 409, { code: 'OTRA_COSA', ventaId: 'v' }))).toBeNull()
    expect(ventaQueYaFacturaLaGuia(new RespuestaConError('x', 409, { code: 'LA_GUIA_YA_TIENE_VENTA' }))).toBeNull()
    expect(ventaQueYaFacturaLaGuia(new Error('se cayó'))).toBeNull()
  })
})
