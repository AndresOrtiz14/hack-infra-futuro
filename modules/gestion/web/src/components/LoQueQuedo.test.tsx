import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { LoQueQuedo } from '../api/informes'
import { VistaDeLoQueQuedo } from './LoQueQuedo'

const datos: LoQueQuedo = {
  desde: '2026-11-01',
  hasta: '2026-11-04',
  ventasNetas: 27697,
  costoDeLoVendido: 22810,
  gastos: 0,
  gastosGenerales: 0,
  loQueQuedo: 4887,
  productosSinCosto: 0,
  vendidoSinCosto: 0,
}

const dibujar = (compacto: boolean, d: LoQueQuedo = datos) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(VistaDeLoQueQuedo, { data: d, compacto }))).replace(
    /<!-- -->/g,
    '',
  )

describe('lo que quedó', () => {
  it('EN LA TARJETA DEL RESUMEN va solo el monto: la cuenta no cabía y se cortaba palabra por palabra', () => {
    const html = dibujar(true)
    expect(html).toContain('Te quedaron')
    expect(html).toContain('$4.887')
    expect(html).not.toContain('Ventas sin IVA')
    expect(html).not.toContain('costó la mercadería')
    expect(html).not.toContain('como los anotaste')
  })

  it('en Reportes sigue la cuenta entera, donde hay espacio', () => {
    const html = dibujar(false)
    expect(html).toContain('Ventas sin IVA')
    expect(html).toContain('Menos lo que te costó la mercadería')
    expect(html).toContain('Menos los gastos')
  })

  it('el aviso de productos sin costo sigue en la tarjeta: cambia lo que de verdad quedó', () => {
    const html = dibujar(true, { ...datos, productosSinCosto: 2 })
    expect(html).toContain('2 productos vendidos no tienen')
    // Su enlace queda por encima del que cubre la ficha del Resumen, que lleva a Gastos.
    expect(html).toMatch(/class="relative z-\[2\][^"]*" href="\/productos"/)
  })
})
