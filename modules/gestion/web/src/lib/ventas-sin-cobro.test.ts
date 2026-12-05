import { describe, expect, it } from 'vitest'
import type { VentaSinCobro } from '../api/ventas-sin-cobro'
import {
  esDeAhora,
  frenoDelCierre,
  medioQueSeIntento,
  nombreDeLaVenta,
  sePuedeDejarCobradaEnSuDia,
  separarBandeja,
  ventasALaVista,
} from './ventas-sin-cobro'

const AHORA = new Date(2026, 10, 28, 21, 0)

const venta = (ventaId: string, extra: Partial<VentaSinCobro> = {}): VentaSinCobro => ({
  ventaId,
  tipoDocumento: 'boleta',
  correlativo: 816,
  folio: 816,
  fecha: new Date(2026, 10, 28, 12, 41).toISOString(),
  sucursalId: 'centro',
  clienteId: 'consumidor-final',
  vendedor: 'María',
  total: 3290,
  cobrado: 0,
  pendiente: 3290,
  delTurnoAbierto: true,
  seAnula: null,
  ...extra,
})

const deAyer = (ventaId: string, pendiente = 1000) =>
  venta(ventaId, { delTurnoAbierto: false, fecha: new Date(2026, 10, 27, 19, 0).toISOString(), pendiente })

describe('el cierre con ventas sin cobro', () => {
  it('UNA VENTA DE ESTE TURNO SIN COBRO FRENA EL CIERRE: si se cerrara, su dinero queda afuera', () => {
    const freno = frenoDelCierre([venta('a'), venta('b', { pendiente: 3000 })])
    expect(freno.frena).toBe(true)
    expect([freno.delTurno.cantidad, freno.delTurno.monto]).toEqual([2, 6290])
  })

  it('las de turnos ya cerrados se avisan pero no frenan: no son de este cajón', () => {
    const freno = frenoDelCierre([deAyer('x', 70441)])
    expect(freno.frena).toBe(false)
    expect([freno.deAntes.cantidad, freno.deAntes.monto]).toEqual([1, 70441])
  })

  it('la que un administrador dejó para anular ya no frena: su dinero no se espera', () => {
    const anulada = venta('a', { seAnula: { por: 'Rosa', el: AHORA.toISOString(), motivo: 'Salió dos veces' } })
    expect(frenoDelCierre([anulada]).frena).toBe(false)
  })

  it('sin ventas sin cobro se cierra como siempre', () => {
    expect(frenoDelCierre([]).frena).toBe(false)
  })
})

describe('qué se ve en cada lugar', () => {
  it('Vender muestra las de ahora; las de antes y las por anular van aparte', () => {
    const porAnular = venta('c', { seAnula: { por: 'Rosa', el: AHORA.toISOString(), motivo: 'Fue una prueba' } })
    const b = separarBandeja([venta('a'), deAyer('b'), porAnular], AHORA)
    expect(b.deAhora.ventas.map((v) => v.ventaId)).toEqual(['a'])
    expect(b.deAntes.ventas.map((v) => v.ventaId)).toEqual(['b'])
    expect(b.porAnular.ventas.map((v) => v.ventaId)).toEqual(['c'])
  })

  it('en un negocio que no abre la caja, la de hoy es de ahora', () => {
    expect(esDeAhora({ delTurnoAbierto: false, fecha: new Date(2026, 10, 28, 9, 0).toISOString() }, AHORA)).toBe(true)
    expect(esDeAhora({ delTurnoAbierto: false, fecha: new Date(2026, 10, 27, 23, 0).toISOString() }, AHORA)).toBe(false)
  })

  it('el comprobante interno no se llama boleta', () => {
    expect(nombreDeLaVenta({ tipoDocumento: 'boleta', correlativo: 816, folio: null })).toBe('Boleta N° 816')
    expect(nombreDeLaVenta({ tipoDocumento: 'ticket', correlativo: 12, folio: null })).toBe('Comprobante interno N° 12')
    expect(nombreDeLaVenta({ tipoDocumento: 'factura', correlativo: null, folio: null })).toBe('Factura')
  })
})

describe('quién ve las ventas de turnos ya cerrados (29-11-2026)', () => {
  const bandeja = separarBandeja([venta('a'), deAyer('x', 4900)], AHORA)

  it('EN CAJA, LAS DE TURNOS CERRADOS LAS VE SOLO EL ADMINISTRADOR: el cajero ve las de su turno y las otras solo se cuentan', () => {
    const cajero = ventasALaVista(bandeja, { enCaja: true, esAdmin: false })
    expect(cajero.enLista.map((v) => v.ventaId)).toEqual(['a'])
    expect(cajero.soloSeCuentan?.cantidad).toBe(1)

    const admin = ventasALaVista(bandeja, { enCaja: true, esAdmin: true })
    expect(admin.enLista.map((v) => v.ventaId)).toEqual(['a', 'x'])
    expect(admin.soloSeCuentan).toBeNull()
  })

  it('en Vender, ni el administrador las lista: se revisan en Caja', () => {
    expect(ventasALaVista(bandeja, { enCaja: false, esAdmin: true }).enLista.map((v) => v.ventaId)).toEqual(['a'])
  })

  it('"se cobró en su día" es solo para la de un turno ya cerrado', () => {
    expect(sePuedeDejarCobradaEnSuDia(deAyer('x'), AHORA)).toBe(true)
    expect(sePuedeDejarCobradaEnSuDia(venta('a'), AHORA)).toBe(false)
  })
})

// Hallazgo F de la revisión del 30-11: si este mostrador sabe con qué se
// intentó cobrar, ese parte elegido; si no, ninguno.
describe('el medio con que parte "Registrar el cobro"', () => {
  const anotado = (ventaId: string, medioPago: string) => ({ ventaId, medioPago })

  it('el que se intentó, si fue uno solo', () => {
    expect(medioQueSeIntento('a', [anotado('a', 'debito'), anotado('b', 'efectivo')])).toBe('debito')
  })

  it('sin anotar, con dos medios o con uno que no se cobra desde acá, ninguno', () => {
    expect(medioQueSeIntento('a', [])).toBeNull()
    expect(medioQueSeIntento('a', [anotado('a', 'efectivo'), anotado('a', 'debito')])).toBeNull()
    expect(medioQueSeIntento('a', [anotado('a', 'fiado')])).toBeNull()
  })
})
