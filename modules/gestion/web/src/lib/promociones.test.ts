import { describe, expect, it } from 'vitest'
import { descuentoDePromocion, descuentosDelProducto, promosQueReemplazaElDescuento, rebajasDelCarrito, type LineaDelCarrito } from './promociones'
import type { Promocion } from '../api/promociones'

/**
 * Los MISMOS casos que el dominio del servidor (`promocion.entity.spec.ts`).
 *
 * Están duplicados a propósito: si las dos versiones del cálculo se separan, el
 * mostrador le dice un precio al cliente y el sistema le cobra otro.
 */
const tresPorMil: Promocion = {
  id: 'p1',
  productoId: 'prod-1',
  items: [],
  nombre: 'Llevando 3, $1.000',
  tipo: 'llevando',
  cantidad: 3,
  precio: 1000,
  porcentaje: null,
  desde: null,
  hasta: null,
  activa: true,
  vigente: true,
}

const combo: Promocion = {
  id: 'c1',
  productoId: null,
  items: [
    { productoId: 'cerveza', cantidad: 6 },
    { productoId: 'hielo', cantidad: 1 },
  ],
  nombre: '6 cervezas y el hielo',
  tipo: 'combo',
  cantidad: null,
  precio: 12000,
  porcentaje: null,
  desde: null,
  hasta: null,
  activa: true,
  vigente: true,
}

const linea = (over: Partial<LineaDelCarrito> = {}): LineaDelCarrito => ({
  id: 'l1',
  productoId: 'prod-1',
  cantidad: 3,
  precio: 400,
  descuento: 0,
  ...over,
})

describe('descuento de una promoción por producto', () => {
  it('llevando 3 a $400 cada uno, paga $1.000: se rebajan $200', () => {
    expect(descuentoDePromocion(tresPorMil, 3, 400)).toBe(200)
  })

  it('llevando 2 no da nada: el cartel dice 3', () => {
    expect(descuentoDePromocion(tresPorMil, 2, 400)).toBe(0)
  })

  it('llevando 7 entran DOS grupos y la que sobra va a precio normal', () => {
    expect(descuentoDePromocion(tresPorMil, 7, 400)).toBe(400)
  })

  it('una promo que no está vigente no descuenta', () => {
    expect(descuentoDePromocion({ ...tresPorMil, vigente: false }, 3, 400)).toBe(0)
  })

  it('el porcentaje rebaja sobre toda la línea', () => {
    const veinte: Promocion = { ...tresPorMil, tipo: 'porcentaje', cantidad: null, precio: null, porcentaje: 20 }
    expect(descuentoDePromocion(veinte, 2, 1500)).toBe(600)
  })

  it('nunca rebaja más que lo que vale la línea', () => {
    // Promo mal cargada: 3 por $1.000 cuando la unidad vale $200.
    expect(descuentoDePromocion(tresPorMil, 3, 200)).toBe(0)
  })
})

describe('las rebajas de todo el carrito', () => {
  it('con dos promos por producto gana la que más le conviene al cliente', () => {
    const mitad: Promocion = {
      ...tresPorMil,
      id: 'p2',
      nombre: '50% off',
      tipo: 'porcentaje',
      cantidad: null,
      precio: null,
      porcentaje: 50,
    }

    const rebajas = rebajasDelCarrito([tresPorMil, mitad], [linea()])

    expect(rebajas).toHaveLength(1)
    expect(rebajas[0].nombre).toBe('50% off')
    expect(rebajas[0].descuento).toBe(600)
  })

  it('la línea con rebaja escrita a mano no se toca', () => {
    expect(rebajasDelCarrito([tresPorMil], [linea({ descuento: 100 })])).toHaveLength(0)
  })

  it('un renglón libre, sin producto, nunca tiene promo', () => {
    expect(rebajasDelCarrito([tresPorMil], [linea({ productoId: null })])).toHaveLength(0)
  })

  describe('combos', () => {
    const carritoDelCombo = (cervezas: number, hielos: number): LineaDelCarrito[] => [
      { id: 'lc', productoId: 'cerveza', cantidad: cervezas, precio: 2200, descuento: 0 },
      { id: 'lh', productoId: 'hielo', cantidad: hielos, precio: 1500, descuento: 0 },
    ]

    it('rebaja lo que se ahorra contra comprarlo suelto', () => {
      // 6 x $2.200 + $1.500 = $14.700, y el combo sale $12.000.
      const rebajas = rebajasDelCarrito([combo], carritoDelCombo(6, 1))
      expect(rebajas.reduce((s, r) => s + r.descuento, 0)).toBe(2700)
    })

    it('la rebaja se reparte entre las líneas del combo, sin perder pesos', () => {
      // Repartida a prorrata: ninguna línea puede quedar con un descuento mayor
      // que su propio valor, que es lo que el documento rechaza.
      const rebajas = rebajasDelCarrito([combo], carritoDelCombo(6, 1))
      const porLinea = new Map(rebajas.map((r) => [r.lineaId, r.descuento]))
      expect((porLinea.get('lc') ?? 0) + (porLinea.get('lh') ?? 0)).toBe(2700)
      expect(porLinea.get('lh') ?? 0).toBeLessThanOrEqual(1500)
    })

    it('sin el hielo no se arma', () => {
      expect(rebajasDelCarrito([combo], carritoDelCombo(6, 0))).toHaveLength(0)
    })

    it('el combo gana sobre la promo por cantidad del mismo producto', () => {
      const porCantidad: Promocion = {
        ...tresPorMil,
        id: 'p9',
        productoId: 'cerveza',
        nombre: 'Llevando 6, $12.500',
        cantidad: 6,
        precio: 12500,
      }

      const rebajas = rebajasDelCarrito([combo, porCantidad], carritoDelCombo(6, 1))

      expect(rebajas.every((r) => r.nombre === '6 cervezas y el hielo')).toBe(true)
      expect(rebajas.reduce((s, r) => s + r.descuento, 0)).toBe(2700)
    })
  })
})

describe('el descuento a mano reemplaza la promo del renglón', () => {
  it('dice qué promo le tocaba y cuánto rebajaba', () => {
    const reemplazadas = promosQueReemplazaElDescuento([tresPorMil], [linea({ id: 'r1', descuento: 100 })])
    // Tres a $400 son $1.200 y la promo los deja en $1.000: rebajaba $200, y
    // el cajero puso $100 a mano.
    expect(reemplazadas.get('r1')).toEqual({ nombre: 'Llevando 3, $1.000', descuento: 200 })
  })

  it('sin descuento a mano, no hay nada que avisar', () => {
    expect(promosQueReemplazaElDescuento([tresPorMil], [linea({ id: 'r1' })]).size).toBe(0)
  })
})

describe('"cualquier lata, 3 por $3.000": la promo de una categoría entera', () => {
  const latas: Promocion = {
    ...tresPorMil,
    id: 'cat',
    productoId: null,
    categoria: 'Latas',
    nombre: 'Latas: llevando 3, $3.000',
    precio: 3000,
  }
  const categoriaDe = (id: string) => ({ cerveza: 'Latas', bebida: 'latas ', pan: 'Panadería' })[id]
  const linea = (id: string, productoId: string, cantidad: number, precio: number): LineaDelCarrito => ({
    id,
    productoId,
    cantidad,
    precio,
    descuento: 0,
  })

  it('suma latas distintas, como el servidor: $600 entre las dos líneas, y el pan no entra', () => {
    const rebajas = rebajasDelCarrito(
      [latas],
      [linea('a', 'cerveza', 2, 1200), linea('b', 'bebida', 1, 1200), linea('c', 'pan', 3, 1200)],
      categoriaDe,
    )
    expect(rebajas).toEqual([
      { lineaId: 'a', descuento: 400, nombre: 'Latas: llevando 3, $3.000' },
      { lineaId: 'b', descuento: 200, nombre: 'Latas: llevando 3, $3.000' },
    ])
  })

  it('sin saber las categorías no muestra nada (el servidor igual la cobra)', () => {
    expect(rebajasDelCarrito([latas], [linea('a', 'cerveza', 3, 1200)])).toEqual([])
  })
})

describe('el redondeo de una presentación no es un descuento a mano (24-10-2026)', () => {
  const seisPorCincoMil: Promocion = { ...tresPorMil, id: 'p6', nombre: '6 por $5.000', cantidad: 6, precio: 5000 }
  // El six-pack de $5.990: 6 latas a $999 y $4 de redondeo.
  const sixPack = linea({ cantidad: 6, precio: 999, redondeo: 4 })

  it('el six-pack con redondeo entra a la promo y paga lo del cartel', () => {
    const rebajas = rebajasDelCarrito([seisPorCincoMil], [sixPack])
    // $5.994 - $990 de promo - $4 de redondeo = $5.000.
    expect(rebajas).toEqual([{ lineaId: 'l1', descuento: 990, nombre: '6 por $5.000' }])
  })

  it('no avisa que un descuento a mano reemplazó la promo: el cajero no escribió nada', () => {
    expect(promosQueReemplazaElDescuento([seisPorCincoMil], [sixPack]).size).toBe(0)
  })
})

describe('el combo se valoriza con las unidades de cada renglón (24-10-2026)', () => {
  const comboCinco: Promocion = { ...combo, nombre: '6 cervezas + hielo $5.000', precio: 5000 }
  const sixPack = linea({ id: 'six', productoId: 'cerveza', cantidad: 6, precio: 1000 })
  const hielo = linea({ id: 'hielo', productoId: 'hielo', cantidad: 1, precio: 1000 })
  const suelta = linea({ id: 'suelta', productoId: 'cerveza', cantidad: 1, precio: 1500 })
  const suma = (r: Array<{ descuento: number }>) => r.reduce((s, x) => s + x.descuento, 0)

  it('rebaja lo mismo sin importar el orden, con las más baratas adentro', () => {
    expect(suma(rebajasDelCarrito([comboCinco], [sixPack, hielo, suelta]))).toBe(2000)
    expect(suma(rebajasDelCarrito([comboCinco], [suelta, sixPack, hielo]))).toBe(2000)
  })

  it('la lata suelta que no entró se cobra entera', () => {
    expect(rebajasDelCarrito([comboCinco], [sixPack, hielo, suelta]).some((r) => r.lineaId === 'suelta')).toBe(false)
  })
})

/**
 * LA PROMO POR CANTIDAD MIRA EL PRODUCTO EN TODA LA CUENTA (#28 de la lista del
 * 29-11). Los mismos casos que `catalogo-promocion.adapter.spec.ts` del servidor.
 */
describe('la promo por cantidad suma las unidades del mismo producto entre renglones', () => {
  const doce: Promocion = { ...tresPorMil, id: 'p12', productoId: 'lata', nombre: 'Llevando 12, $10.000', cantidad: 12, precio: 10_000 }

  it('dos renglones de 6 latas a $1.000 entran a "llevando 12": $2.000 repartidos entre los dos', () => {
    const rebajas = rebajasDelCarrito([doce], [
      linea({ id: 'a', productoId: 'lata', cantidad: 6, precio: 1000 }),
      linea({ id: 'b', productoId: 'lata', cantidad: 6, precio: 1000 }),
    ])

    expect(rebajas).toEqual([
      { lineaId: 'a', descuento: 1000, nombre: 'Llevando 12, $10.000' },
      { lineaId: 'b', descuento: 1000, nombre: 'Llevando 12, $10.000' },
    ])
  })

  it('pesar dos veces suma: 0,8 kg y 1,4 kg entran a "2 kg a $15.000"', () => {
    const dosKilos: Promocion = { ...tresPorMil, id: 'q', productoId: 'queso', nombre: '2 kg a $15.000', cantidad: 2, precio: 15_000 }
    const rebajas = rebajasDelCarrito([dosKilos], [
      linea({ id: 'a', productoId: 'queso', cantidad: 0.8, precio: 9000 }),
      linea({ id: 'b', productoId: 'queso', cantidad: 1.4, precio: 9000 }),
    ])

    expect(rebajas.reduce((s, r) => s + r.descuento, 0)).toBe(3000)
  })

  it('con 11 en dos renglones no hay grupo completo', () => {
    const rebajas = rebajasDelCarrito([doce], [
      linea({ id: 'a', productoId: 'lata', cantidad: 6, precio: 1000 }),
      linea({ id: 'b', productoId: 'lata', cantidad: 5, precio: 1000 }),
    ])

    expect(rebajas).toEqual([])
  })

  it('con un solo renglón da lo mismo que antes', () => {
    for (const cantidad of [5, 12, 13, 24, 30]) {
      expect(descuentosDelProducto(doce, [{ cantidad, precio: 998.33 }])).toEqual([descuentoDePromocion(doce, cantidad, 998.33)])
    }
  })
})
