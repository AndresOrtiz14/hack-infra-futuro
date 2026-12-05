import { describe, expect, it } from 'vitest'
import type { VentaNombrable } from './notas'
import { calzaConLaVenta, deLaMasNueva, origenEnPalabras, ventasQueCalzan } from './nota-sobre-que-venta'

const conFolio: VentaNombrable = {
  id: 'v-816',
  tipoDocumento: 'boleta',
  correlativo: 16,
  folioAsignado: 816,
  fecha: '2026-10-15T12:00:00.000Z',
  totales: { total: 4500 },
}
const sinFolio: VentaNombrable = {
  id: 'v-1',
  tipoDocumento: 'boleta',
  correlativo: 1,
  fecha: '2026-08-10T12:00:00.000Z',
  totales: { total: 12990 },
}
const facturaSinFolio: VentaNombrable = { id: 'v-f', tipoDocumento: 'factura', correlativo: 7 }
const interno: VentaNombrable = {
  id: 'v-ni',
  tipoDocumento: 'ticket',
  correlativo: 2,
  fecha: '2026-10-16T09:00:00.000Z',
  totales: { total: 800 },
}
const todas = [sinFolio, conFolio, interno]

describe('sobre qué venta va la nota, en palabras', () => {
  it('la boleta sin número del SII se dice en palabras, sin "folio" ni "ref."', () => {
    const texto = origenEnPalabras('v-1', todas)
    expect(texto).toBe('Boleta de la venta 1, sin número del SII')
    expect(texto).not.toMatch(/folio|ref\./)
  })

  it('la factura sin número también', () => {
    expect(origenEnPalabras('v-f', [facturaSinFolio])).toBe('Factura de la venta 7, sin número del SII')
  })

  it('la que tiene número se nombra por el del papel, como siempre', () => {
    expect(origenEnPalabras('v-816', todas)).toBe('Boleta N° 816')
  })

  it('el comprobante interno queda con su número interno', () => {
    expect(origenEnPalabras('v-ni', todas)).toBe('Comprobante interno N° 2')
  })

  it('si la venta no está entre las traídas, no inventa nada', () => {
    expect(origenEnPalabras('otra', todas)).toBe('')
    expect(origenEnPalabras(undefined, todas)).toBe('')
  })
})

describe('el desplegable de ventas', () => {
  it('va de la más nueva a la más vieja', () => {
    expect(deLaMasNueva(todas).map((v) => v.id)).toEqual(['v-ni', 'v-816', 'v-1'])
  })

  it('las que no tienen fecha van al final', () => {
    expect(deLaMasNueva([facturaSinFolio, sinFolio]).map((v) => v.id)).toEqual(['v-1', 'v-f'])
  })

  it('encuentra por el número del papel, por el de la venta y por el monto', () => {
    expect(calzaConLaVenta(conFolio, '816')).toBe(true)
    expect(calzaConLaVenta(conFolio, '16')).toBe(true)
    expect(calzaConLaVenta(conFolio, '$4.500')).toBe(true)
    expect(calzaConLaVenta(sinFolio, '4.500')).toBe(false)
    expect(calzaConLaVenta(sinFolio, 'cerveza')).toBe(false)
  })

  it('sin nada escrito muestra todas, ordenadas', () => {
    const r = ventasQueCalzan(todas, '  ')
    expect(r.opciones.map((v) => v.id)).toEqual(['v-ni', 'v-816', 'v-1'])
    expect(r.unica).toBeNull()
  })

  it('cuando calza una sola, la propone para elegirla', () => {
    const r = ventasQueCalzan(todas, '12990')
    expect(r.calzan).toBe(1)
    expect(r.unica?.id).toBe('v-1')
  })

  it('la elegida no se cae de la lista aunque no calce', () => {
    const r = ventasQueCalzan(todas, '816', 'v-1')
    expect(r.opciones.map((v) => v.id)).toEqual(['v-1', 'v-816'])
    expect(r.calzan).toBe(1)
  })
})
