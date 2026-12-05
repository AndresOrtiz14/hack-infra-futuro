import { describe, expect, it } from 'vitest'
import { avisoDePreciosAlDia, preciosAlDia } from './precios-al-dia'

const leche = { id: 'leche', nombre: 'Leche 1 L', precio: 1150, activo: true }
const fideos = { id: 'fideos', nombre: 'Fideos', precio: 990, activo: true }
const renglon = (productoId: string | null, precio: number, cantidad = 1, descuento = 0) => ({
  productoId,
  descripcion: productoId === 'leche' ? 'Leche 1 L' : productoId === 'fideos' ? 'Fideos' : 'Varios',
  precio,
  cantidad,
  descuento,
})

describe('preciosAlDia', () => {
  it('el precio de lista que subió en otro equipo pasa a la cuenta, y se dice', () => {
    const r = preciosAlDia([leche], [{ ...leche, precio: 1650 }], [renglon('leche', 1150, 2)])
    expect(r.renglones[0].precio).toBe(1650)
    expect(r.cambios).toEqual([{ descripcion: 'Leche 1 L', antes: 1150, ahora: 1650 }])
  })

  it('sin cambios devuelve la misma cuenta', () => {
    const cuenta = [renglon('leche', 1150)]
    const r = preciosAlDia([leche], [leche], cuenta)
    expect(r.renglones).toBe(cuenta)
    expect(avisoDePreciosAlDia(r, true)).toBeNull()
  })

  it('un precio que no venía de la lista (balanza, cliente, a mano) no se toca', () => {
    const r = preciosAlDia([leche], [{ ...leche, precio: 1650 }], [renglon('leche', 1000)])
    expect(r.renglones[0].precio).toBe(1000)
    expect(r.cambios).toEqual([])
  })

  it('el escalón mayorista se sigue respetando con la lista nueva', () => {
    const antes = { ...fideos, escalonesDePrecio: [{ desde: 10, precio: 900 }] }
    const ahora = { ...fideos, precio: 1090, escalonesDePrecio: [{ desde: 10, precio: 950 }] }
    const r = preciosAlDia([antes], [ahora], [renglon('fideos', 900, 12)])
    expect(r.renglones[0].precio).toBe(950)
  })

  it('el descuento a mano no queda más grande que el renglón', () => {
    const r = preciosAlDia([leche], [{ ...leche, precio: 500 }], [renglon('leche', 1150, 1, 800)])
    expect(r.renglones[0].descuento).toBe(500)
  })

  it('lo desactivado o borrado queda fuera de venta, y el renglón libre no', () => {
    const r = preciosAlDia(
      [leche, fideos],
      [{ ...leche, activo: false }],
      [renglon('leche', 1150), renglon('fideos', 990), renglon(null, 500)],
    )
    expect(r.fueraDeVenta).toEqual(['Leche 1 L', 'Fideos'])
  })

  it('el aviso nombra el producto, el precio nuevo y qué hacer', () => {
    const r = preciosAlDia([leche], [{ ...leche, precio: 1650 }], [renglon('leche', 1150)])
    expect(avisoDePreciosAlDia(r, true)).toBe(
      'Cambió el precio: Leche 1 L ahora vale $1.650 (antes $1.150). Revisa el total y cobra de nuevo.',
    )
    const fuera = preciosAlDia([leche], [], [renglon('leche', 1150)])
    expect(avisoDePreciosAlDia(fuera, true)).toBe('Leche 1 L ya no está a la venta: quítalo de la cuenta para cobrar.')
  })
})
