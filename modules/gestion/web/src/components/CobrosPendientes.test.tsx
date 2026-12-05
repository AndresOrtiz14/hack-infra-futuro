import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BandejaDeVentasSinCobro, VentaSinCobro } from '../api/ventas-sin-cobro'

/**
 * EL AVISO DE VENTAS SIN COBRO LEE DEL SERVIDOR, dibujado de verdad.
 *
 * Antes la lista vivía en el navegador que vendió: con el localStorage vacío
 * (otro equipo, la respuesta perdida al emitir) no aparecía nada, y "Ya estaba
 * cobrada" la borraba sin rastro. Acá el navegador no tiene nada anotado y la
 * venta igual aparece, porque la trae el servidor.
 */

let bandeja: BandejaDeVentasSinCobro | null = null
vi.mock('../lib/ventas-sin-cobro', async (original) => ({
  ...(await original<typeof import('../lib/ventas-sin-cobro')>()),
  useVentasSinCobro: () => ({ bandeja, recargar: () => {} }),
}))

const HOY = new Date()
const venta = (ventaId: string, extra: Partial<VentaSinCobro> = {}): VentaSinCobro => ({
  ventaId,
  tipoDocumento: 'boleta',
  correlativo: 816,
  folio: 816,
  fecha: HOY.toISOString(),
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
const deUnTurnoCerrado = (ventaId: string) =>
  venta(ventaId, { delTurnoAbierto: false, fecha: new Date(HOY.getTime() - 3 * 86_400_000).toISOString(), pendiente: 70441 })

async function dibujar(props: { enCaja?: boolean; esAdmin?: boolean } = {}): Promise<string> {
  const { CobrosPendientes } = await import('./CobrosPendientes')
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CobrosPendientes, props)))
}

describe('CobrosPendientes', () => {
  afterEach(() => {
    bandeja = null
  })

  it('EN VENDER, LA VENTA QUE EL SERVIDOR SABE SIN COBRO APARECE aunque este navegador no tenga nada anotado', async () => {
    bandeja = { ventas: [venta('a')], cantidad: 1, pendiente: 3290 }
    const html = await dibujar()
    expect(html).toContain('Hay 1 venta emitida cuyo dinero no entró a la caja')
    expect(html).toContain('Boleta N° 816 · $3.290')
    expect(html).toContain('vendió María')
    // Ya no hay cómo borrarla sin dejar rastro.
    expect(html).not.toContain('Ya estaba cobrada')
  })

  it('en Vender, las de turnos ya cerrados solo se cuentan: las revisa un administrador en Caja', async () => {
    bandeja = { ventas: [deUnTurnoCerrado('x')], cantidad: 1, pendiente: 70441 }
    const html = await dibujar()
    expect(html).not.toContain('Revisar')
    expect(html).toContain('Hay 1 venta de un turno anterior sin cobro ($70.441). Las revisa un administrador en Caja.')
  })

  it('en Caja el administrador ve todas, y las que quedaron para anular con el enlace para emitir la nota', async () => {
    const porAnular = venta('c', { seAnula: { por: 'Rosa', el: HOY.toISOString(), motivo: 'Salió dos veces' } })
    bandeja = { ventas: [venta('a'), deUnTurnoCerrado('x'), porAnular], cantidad: 2, pendiente: 73731 }
    const html = await dibujar({ enCaja: true, esAdmin: true })
    expect(html).toContain('Hay 2 ventas emitidas cuyo dinero no entró a la caja')
    expect(html).toContain('de un turno ya cerrado')
    expect(html).toContain('1 venta por anular con nota de crédito ($3.290)')
    expect(html).toContain('Salió dos veces · Rosa')
    expect(html).toContain('href="/ventas?abrir=c"')
  })

  it('EN CAJA, EL CAJERO NO VE LAS DE TURNOS YA CERRADOS: solo las de su turno, y las otras se cuentan', async () => {
    bandeja = { ventas: [venta('a'), deUnTurnoCerrado('x')], cantidad: 2, pendiente: 73731 }
    const html = await dibujar({ enCaja: true })
    expect(html).toContain('Hay 1 venta emitida cuyo dinero no entró a la caja')
    expect(html).not.toContain('de un turno ya cerrado')
    expect(html).toContain('Hay 1 venta de un turno anterior sin cobro ($70.441). Las revisa un administrador.')
  })

  it('al revisar una de un turno ya cerrado se ofrece "Se cobró en su día"; a la de ahora, no', async () => {
    const { RevisarVenta } = await import('./CobrosPendientes')
    const revisar = (v: VentaSinCobro) =>
      renderToStaticMarkup(createElement(RevisarVenta, { venta: v, onClose: () => {}, onResuelto: () => {} }))
    expect(revisar(deUnTurnoCerrado('x'))).toContain('Se cobró en su día')
    expect(revisar(venta('a'))).not.toContain('Se cobró en su día')
  })

  it('sin ventas sin cobro, o si el servidor no contestó, no dibuja nada', async () => {
    bandeja = { ventas: [], cantidad: 0, pendiente: 0 }
    expect(await dibujar({ enCaja: true })).toBe('')
    bandeja = null
    expect(await dibujar({ enCaja: true })).toBe('')
  })

  it('el aviso del cierre dice cuánto falta del turno y que no se puede cerrar así', async () => {
    const { AvisoDeVentasSinCobro } = await import('./CobrosPendientes')
    const { frenoDelCierre } = await import('../lib/ventas-sin-cobro')
    const html = renderToStaticMarkup(
      createElement(AvisoDeVentasSinCobro, { freno: frenoDelCierre([venta('a'), venta('b', { pendiente: 3000 })]) }),
    )
    expect(html).toContain('Tienes 2 ventas sin cobro por $6.290: cóbralas o anúlalas antes de cerrar.')
  })

  // Hallazgo F de la revisión del 30-11: "Registrar el cobro" partía en
  // Efectivo, y la venta pagada con débito dejaba al cajón esperando billetes.
  it('registrar el cobro parte sin medio elegido y no deja registrar sin elegirlo', async () => {
    const { RevisarVenta } = await import('./CobrosPendientes')
    const html = renderToStaticMarkup(
      createElement(RevisarVenta, { venta: venta('a'), onClose: () => {}, onResuelto: () => {} }),
    )
    expect(html).toContain('Elige con qué se pagó')
    expect(html).not.toMatch(/<option value="efectivo" selected/)
    const boton = html.match(/<button[^>]*>Registrar el cobro de \$3\.290<\/button>/)?.[0] ?? ''
    expect(boton).toMatch(/disabled=""/)
  })
})
