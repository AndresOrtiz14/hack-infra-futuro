import { describe, expect, it } from 'vitest'
import { loQueSeHornea, notaDeLoPerdido, totalEscrito, totalesPorUnidad } from './cierre-de-produccion'

const pan = { unidad: 'kg', producido: 20.5, vendido: 18, perdido: 1.5 }
const torta = { unidad: 'un', producido: 3, vendido: 3, perdido: 0 }

describe('El cierre de la producción', () => {
  it('no suma kilos con tortas: 20,5 kg y 3 no son 23.8', () => {
    const totales = totalesPorUnidad([pan, torta])
    expect(totalEscrito(totales, 'producido')).toBe('3 · 20,5 kg')
    expect(totalEscrito(totales, 'producido')).not.toContain('23')
  })

  it('con una sola unidad se lee como siempre, con coma', () => {
    const totales = totalesPorUnidad([pan, { ...pan, producido: 2.25 }])
    expect(totalEscrito(totales, 'producido')).toBe('22,75 kg')
  })

  it('"un" y la unidad vacía son lo mismo: de a uno', () => {
    const totales = totalesPorUnidad([torta, { ...torta, unidad: '' }])
    expect(totales).toHaveLength(1)
    expect(totalEscrito(totales, 'producido')).toBe('6')
  })

  it('el porcentaje perdido va por unidad cuando hay más de una', () => {
    expect(notaDeLoPerdido(totalesPorUnidad([pan]))).toBe('7% de lo que hiciste')
    expect(notaDeLoPerdido(totalesPorUnidad([pan, torta]))).toBe('0% de lo de a uno, 7% de los kg')
  })

  it('sin producción no hay porcentaje', () => {
    expect(notaDeLoPerdido([])).toBeUndefined()
    expect(totalEscrito([], 'perdido')).toBe('0')
  })
})

describe('loQueSeHornea', () => {
  const productos = [
    { id: 'marraqueta', nombre: 'Marraqueta' },
    { id: 'harina', nombre: 'Harina' },
    { id: 'levadura', nombre: 'Levadura' },
  ]

  it('no ofrece los insumos de las recetas: la harina se compra, no sale del horno', () => {
    expect(loQueSeHornea(productos, ['harina', 'levadura']).map((p) => p.id)).toEqual(['marraqueta'])
  })

  it('sin recetas (o con un servidor de antes) ofrece todo, como siempre', () => {
    expect(loQueSeHornea(productos, [])).toEqual(productos)
  })
})
