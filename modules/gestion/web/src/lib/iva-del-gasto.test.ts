import { describe, expect, it } from 'vitest'
import { conLoQueResta, ivaIncluido, ivaParaGuardar, loQueRestaElGasto } from './iva-del-gasto'

describe('el IVA de la factura del gasto (24-10-2026)', () => {
  it('sugiere el 19% que va incluido en el total', () => {
    expect(ivaIncluido(11900)).toBe(1900)
    expect(ivaIncluido(0)).toBe(0)
  })

  it('sin factura no manda IVA: el gasto se resta entero, como siempre', () => {
    expect(ivaParaGuardar(false, '1900', 11900)).toEqual({})
  })

  it('con factura manda lo escrito, o el 19% incluido si no se escribió', () => {
    expect(ivaParaGuardar(true, '1.500', 11900)).toEqual({ ivaFactura: 1500 })
    expect(ivaParaGuardar(true, '', 11900)).toEqual({ ivaFactura: 1900 })
  })

  it('un IVA que no cabe en el total no se guarda', () => {
    expect(ivaParaGuardar(true, '12000', 11900).error).toBeDefined()
  })

  it('lo que resta es el neto si trae factura, y el monto si no', () => {
    expect(loQueRestaElGasto({ monto: 11900, ivaFactura: 1900 })).toBe(10000)
    expect(loQueRestaElGasto({ monto: 5000 })).toBe(5000)
  })
})

describe('una sola cifra de gasto (28-11-2026)', () => {
  it('los gastos de Reportes son los mismos que resta Lo que quedó: sin el IVA de la factura', () => {
    // Luz con factura por $11.900 (IVA $1.900) y $2.500 de aseo sin factura.
    const gastos = [
      { id: 'luz', monto: 11_900, ivaFactura: 1_900 },
      { id: 'aseo', monto: 2_500, ivaFactura: null },
    ]
    const netos = conLoQueResta(gastos)
    expect(netos.map((g) => g.monto)).toEqual([10_000, 2_500])
    expect(netos.reduce((s, g) => s + g.monto, 0)).toBe(12_500)
    // No toca los gastos de la lista.
    expect(gastos[0].monto).toBe(11_900)
  })
})
