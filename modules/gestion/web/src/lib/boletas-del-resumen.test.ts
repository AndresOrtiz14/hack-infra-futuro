import { describe, expect, it } from 'vitest'
import { cifrasDeBoletas } from './boletas-del-resumen'

describe('La ficha de boletas del Resumen', () => {
  it('sin boletas exentas, un solo número: nada de "16 · 0 · 16"', () => {
    expect(cifrasDeBoletas({ total: 16, exentas: 0, afectas: 16 })).toEqual([{ valor: 16, etiqueta: 'con IVA' }])
  })

  it('con exentas, las tres cifras como las separa el SII', () => {
    expect(cifrasDeBoletas({ total: 16, exentas: 4, afectas: 12 })).toEqual([
      { valor: 12, etiqueta: 'con IVA' },
      { valor: 4, etiqueta: 'exentas' },
      { valor: 16, etiqueta: 'totales' },
    ])
  })
})
