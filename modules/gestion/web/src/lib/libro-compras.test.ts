import { describe, expect, it } from 'vitest'
import type { FilaLibroCompras } from '../api/reportes'
import { columnasLibroCompras } from './libro-compras'

const fila = (cambios: Partial<FilaLibroCompras>): FilaLibroCompras => ({
  fecha: '2026-10-18',
  numeroDocumento: '4521',
  rutProveedor: '96989120-4',
  proveedor: 'Distribuidora del Sur',
  neto: 10_000,
  iva: 1_900,
  otrosImpuestos: 0,
  ilaPorCodigo: [],
  total: 11_900,
  anulada: false,
  ...cambios,
})

const encabezados = (filas: FilaLibroCompras[]) => columnasLibroCompras(filas).map((c) => c.encabezado)
const celda = (filas: FilaLibroCompras[], encabezado: string, f: FilaLibroCompras) =>
  columnasLibroCompras(filas).find((c) => c.encabezado === encabezado)!.valor(f)

describe('el libro de compras para el contador', () => {
  it('trae los otros impuestos, que antes se perdían', () => {
    const pisco = fila({ otrosImpuestos: 3_150, total: 15_050 })
    expect(celda([pisco], 'Otros impuestos', pisco)).toBe(3_150)
  })

  it('separa el impuesto a las bebidas por código, solo los que aparecen', () => {
    const pisco = fila({
      otrosImpuestos: 4_350,
      ilaPorCodigo: [
        { codigo: '24', tasa: 31.5, monto: 3_150 },
        { codigo: '27', tasa: 10, monto: 1_200 },
      ],
    })
    const verduras = fila({ numeroDocumento: '88' })
    const filas = [pisco, verduras]
    expect(encabezados(filas)).toEqual([
      'Fecha',
      'Tipo',
      'Documento',
      'RUT',
      'Proveedor',
      'Neto',
      'IVA',
      'Otros impuestos',
      'ILA 24 · Licores y destilados · 31,5 %',
      'ILA 27 · Bebidas · 10 %',
      'Total',
      'Estado',
    ])
    expect(celda(filas, 'ILA 24 · Licores y destilados · 31,5 %', pisco)).toBe(3_150)
    expect(celda(filas, 'ILA 27 · Bebidas · 10 %', verduras)).toBe('')
  })

  it('sin bebidas en el período no agrega columnas vacías', () => {
    expect(encabezados([fila({})])).not.toContain('ILA 24 · Licores y destilados · 31,5 %')
  })

  // Auditoría del 19-10: la nota de crédito del proveedor entra al libro, en negativo.
  it('dice qué papel es cada fila, y la nota de crédito se nombra', () => {
    const nota = fila({ numeroDocumento: '311', tipoDocumento: 'nota_credito', neto: -2_000, iva: -380, total: -2_380 })
    const factura = fila({})
    expect(celda([nota, factura], 'Tipo', nota)).toBe('Nota de crédito')
    expect(celda([nota, factura], 'Tipo', factura)).toBe('Factura')
    expect(celda([nota, factura], 'IVA', nota)).toBe(-380)
  })
})
