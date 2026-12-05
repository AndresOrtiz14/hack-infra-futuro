import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BandejaDeVentasSinCobro } from '../api/ventas-sin-cobro'

/**
 * LA BANDEJA SE PIDE UNA VEZ (hallazgo H de la revisión del 30-11). Cada venta
 * pedía tres veces `GET /ventas-sin-cobro`, y esa consulta recorre toda la
 * historia del negocio. Acá se cuenta cuántas veces se pide.
 */

const sesion = { tenant: 'minimarket' as string | null, sucursal: null as string | null }
vi.mock('../api/client', () => ({ tokens: sesion }))

const listar = vi.fn<() => Promise<BandejaDeVentasSinCobro>>()
vi.mock('../api/ventas-sin-cobro', () => ({ ventasSinCobroApi: { listar: () => listar() } }))

const VACIA: BandejaDeVentasSinCobro = { ventas: [], cantidad: 0, pendiente: 0 }

async function cargar() {
  const bandeja = await import('./bandeja-de-ventas-sin-cobro')
  const { cobrosPendientes, GRACIA_EN_VUELO_MS } = await import('./cobros-pendientes')
  return { ...bandeja, cobrosPendientes, GRACIA_EN_VUELO_MS }
}

const cobro = (ventaId: string) => ({
  ventaId,
  clienteId: '',
  monto: 3290,
  medioPago: 'debito',
  fecha: new Date().toISOString(),
  detalle: 'Boleta de $3.290',
})

describe('la bandeja de ventas sin cobro, compartida', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    listar.mockReset()
    listar.mockResolvedValue(VACIA)
    sesion.sucursal = null
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => guardado.set(k, v),
      removeItem: (k: string) => guardado.delete(k),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('tres lugares en pantalla (el aviso, Caja y el freno del cierre) la piden una sola vez', async () => {
    const b = await cargar()
    for (let i = 0; i < 3; i++) {
      b.suscribirALaBandeja(() => {})
      b.asegurarLaBandeja()
    }
    await vi.advanceTimersByTimeAsync(0)
    // Lo mismo cuando el reloj o la pestaña piden refrescar todos juntos.
    for (let i = 0; i < 3; i++) b.asegurarLaBandeja(b.UNA_LECTURA_RECIENTE_MS)
    await vi.advanceTimersByTimeAsync(0)
    expect(listar).toHaveBeenCalledTimes(1)
    expect(b.laBandeja()).toEqual(VACIA)
  })

  it('una venta que se cobra bien no la vuelve a pedir', async () => {
    const b = await cargar()
    b.suscribirALaBandeja(() => {})
    b.asegurarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    b.cobrosPendientes.anotar(cobro('v1'))
    b.cobrosPendientes.resolver('v1')
    await vi.advanceTimersByTimeAsync(b.GRACIA_EN_VUELO_MS * 2)
    expect(listar).toHaveBeenCalledTimes(1)
  })

  it('el cobro que falla se pide una vez, cuando vence la gracia: ahí es cuando se muestra', async () => {
    const b = await cargar()
    b.suscribirALaBandeja(() => {})
    b.asegurarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    b.cobrosPendientes.anotar(cobro('v1'))
    await vi.advanceTimersByTimeAsync(b.GRACIA_EN_VUELO_MS - 1_000)
    expect(listar).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(listar).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(b.GRACIA_EN_VUELO_MS * 2)
    expect(listar).toHaveBeenCalledTimes(2)
  })

  it('cobrar o anular desde una bandeja la pone al día para todas con una lectura', async () => {
    const b = await cargar()
    const vistos: number[] = []
    b.suscribirALaBandeja(() => vistos.push(1))
    b.suscribirALaBandeja(() => vistos.push(2))
    b.asegurarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    void b.recargarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    expect(listar).toHaveBeenCalledTimes(2)
    expect(vistos).toEqual([1, 2, 1, 2])
  })

  it('otro local es otra clave: no muestra la bandeja del anterior y la pide de nuevo', async () => {
    const b = await cargar()
    b.suscribirALaBandeja(() => {})
    b.asegurarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    sesion.sucursal = 'centro'
    expect(b.laBandeja()).toBeNull()
    b.asegurarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    expect(listar).toHaveBeenCalledTimes(2)
    expect(b.laBandeja()).toEqual(VACIA)
  })
})

/**
 * EL CIERRE PIDE UNA LECTURA DE AHORA (hallazgo 1.2 del ciclo del 01-12). La
 * cajera estuvo una hora en otra pantalla y entra a cerrar: la bandeja
 * compartida era de hace una hora, y una venta sin cobro hecha en otro
 * computador no frenaba el cierre. El servidor no lo revisa al cerrar.
 */
describe('el freno del cierre con la bandeja al día', () => {
  const sinCobro = (ventaId: string, delTurnoAbierto = true) => ({
    ventaId,
    tipoDocumento: 'boleta',
    correlativo: 816,
    folio: 816,
    fecha: new Date().toISOString(),
    sucursalId: 'centro',
    clienteId: '',
    vendedor: 'Rosa',
    total: 3290,
    cobrado: 0,
    pendiente: 3290,
    delTurnoAbierto,
    seAnula: null,
  })
  const conUna: BandejaDeVentasSinCobro = { ventas: [sinCobro('v-otro-computador')], cantidad: 1, pendiente: 3290 }

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    listar.mockReset()
    listar.mockResolvedValue(VACIA)
    sesion.sucursal = null
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => guardado.set(k, v),
      removeItem: (k: string) => guardado.delete(k),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('la venta sin cobro hecha en otro computador, después de la lectura compartida, frena el cierre', async () => {
    const b = await cargar()
    const { frenoConLaBandejaAlDia, frenoDelCierre } = await import('./ventas-sin-cobro')
    b.suscribirALaBandeja(() => {})
    b.asegurarLaBandeja()
    await vi.advanceTimersByTimeAsync(0)
    // En otro computador quedó una venta del turno sin cobro.
    listar.mockResolvedValue(conUna)
    // La lectura compartida es reciente y no se repite: el freno de antes no frenaba.
    b.asegurarLaBandeja(b.UNA_LECTURA_RECIENTE_MS)
    await vi.advanceTimersByTimeAsync(0)
    expect(frenoDelCierre(b.laBandeja()?.ventas ?? []).frena).toBe(false)
    // La lectura de ahora, la que piden las tres pantallas de cierre, sí la trae.
    const freno = await frenoConLaBandejaAlDia()
    expect(freno.frena).toBe(true)
    expect(freno.delTurno.cantidad).toBe(1)
    // Y queda en la bandeja compartida: el aviso del cierre la muestra.
    expect(b.laBandeja()).toEqual(conUna)
  })

  it('una lectura que ya iba en vuelo empezó antes: se espera y se pide otra', async () => {
    const b = await cargar()
    let soltar: (v: BandejaDeVentasSinCobro) => void = () => {}
    listar.mockReturnValueOnce(new Promise((r) => (soltar = r)))
    void b.recargarLaBandeja()
    listar.mockResolvedValue(conUna)
    const leida = b.leerLaBandejaAhora()
    soltar(VACIA)
    expect(await leida).toEqual(conUna)
    expect(listar).toHaveBeenCalledTimes(2)
  })

  it('las ventas de turnos anteriores no frenan, aunque la lectura sea de ahora', async () => {
    const b = await cargar()
    const { frenoConLaBandejaAlDia } = await import('./ventas-sin-cobro')
    b.suscribirALaBandeja(() => {})
    listar.mockResolvedValue({ ventas: [sinCobro('v-ayer', false)], cantidad: 1, pendiente: 3290 })
    expect((await frenoConLaBandejaAlDia()).frena).toBe(false)
  })
})
