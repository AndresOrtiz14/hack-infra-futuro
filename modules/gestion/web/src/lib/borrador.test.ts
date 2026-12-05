import { describe, expect, it } from 'vitest'
import { anotarCambios, preciosDelBorrador, sinLoGuardado, type Borrador } from './borrador'

const cambio = (id: string, campo: string, valor: number | string | null) => ({ id, campo, valor, fila: id })
const anotar = (borrador: Borrador<string>, ...cambios: Array<ReturnType<typeof cambio>>) => anotarCambios(borrador, cambios)

describe('el borrador de la tabla', () => {
  it('una celda es un cambio, aunque se escriba dos veces, y vaciarla la deja como estaba', () => {
    const uno = anotar([], cambio('pan', 'precio', 2000), cambio('pan', 'precio', 2100), cambio('pan', 'costo', 900))
    expect(uno.map((c) => c.valor)).toEqual([2100, 900])
    expect(anotar(uno, cambio('pan', 'precio', null)).map((c) => c.campo)).toEqual(['costo'])
  })

  it('después de guardar queda lo que falló y lo que se volvió a cambiar mientras se guardaba', () => {
    const guardando = anotar([], cambio('pan', 'precio', 2000), cambio('té', 'precio', 1000))
    const ahora = anotar(guardando, cambio('pan', 'precio', 2100), cambio('sal', 'precio', 500))
    expect(sinLoGuardado(ahora, guardando).map((c) => [c.id, c.valor])).toEqual([['pan', 2100], ['sal', 500]])
  })

  it('el precio y el costo de un producto van juntos, y lo demás no va con los precios', () => {
    const celdas = anotar([], cambio('pan', 'precio', 2000), cambio('té', 'categoria', 'Té'), cambio('pan', 'costo', 900))
    expect(preciosDelBorrador(celdas)).toEqual([{ productoId: 'pan', precio: 2000, costo: 900 }])
  })
})
