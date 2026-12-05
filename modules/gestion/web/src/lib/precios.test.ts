import { describe, expect, it } from 'vitest'
import {
  exentoVenta,
  ivaVenta,
  lineaIva,
  lineaNeto,
  lineaTotal,
  netoVenta,
  precioPorCantidad,
  totalVenta,
  type LineaPrecio,
} from './precios'

/**
 * PRIMER TEST DEL FRONT, y no es casualidad que sea este: acá está la plata.
 *
 * El POS calcula neto e IVA por su cuenta para mostrar el total y armar el
 * ticket, y el backend hace el MISMO cálculo para el DTE que va al SII
 * (`LineaVenta.subtotal()`). Son dos implementaciones de la misma regla en dos
 * lenguajes distintos. Si una se mueve, el papel que recibe el cliente deja de
 * cuadrar con el documento tributario y el síntoma aparece semanas después, en
 * el escritorio del contador.
 *
 * Los casos elegidos son los que rompen a mano, no los redondos.
 */

const linea = (props: Partial<LineaPrecio> = {}): LineaPrecio => ({
  precio: 1000,
  cantidad: 1,
  descuento: 0,
  tasaIva: '19',
  ...props,
})

describe('precio bruto por línea', () => {
  it('el total es el precio de góndola, exacto', () => {
    // La promesa del producto: lo que dice el estante es lo que se cobra.
    expect(lineaTotal(linea({ precio: 2490, cantidad: 2 }))).toBe(4980)
  })

  it('total = neto + IVA, siempre, aunque la división no sea exacta', () => {
    // 2.490 / 1,19 = 2.092,43... El IVA es la DIFERENCIA justamente para que
    // esta igualdad no se rompa nunca por redondeo.
    const it = linea({ precio: 2490 })
    expect(lineaNeto(it)).toBe(2092)
    expect(lineaIva(it)).toBe(398)
    expect(lineaNeto(it) + lineaIva(it)).toBe(lineaTotal(it))
  })

  it('el neto se deriva de la línea COMPLETA, no por unidad', () => {
    // Por unidad: round(2490/1,19) x 3 = 2092 x 3 = 6276.
    // Por línea:  round(7470/1,19)     = 6277. Un peso de diferencia, y el que
    // vale es el de la línea, que es lo que hace el backend.
    const it = linea({ precio: 2490, cantidad: 3 })
    expect(lineaNeto(it)).toBe(6277)
    expect(lineaNeto(it)).not.toBe(Math.round(2490 / 1.19) * 3)
  })

  it('en una línea exenta el neto es el total y el IVA es cero', () => {
    const it = linea({ precio: 1000, tasaIva: '0' })
    expect(lineaNeto(it)).toBe(1000)
    expect(lineaIva(it)).toBe(0)
  })

  it('el descuento se aplica en bruto y el neto se recalcula sobre lo rebajado', () => {
    const it = linea({ precio: 10000, descuento: 1000 })
    expect(lineaTotal(it)).toBe(9000)
    expect(lineaNeto(it)).toBe(7563) // round(9000 / 1,19)
    expect(lineaNeto(it) + lineaIva(it)).toBe(9000)
  })

  it('un descuento mayor que la línea no la deja negativa', () => {
    // Que el dominio lo rechace es otra cosa: acá se protege la pantalla de
    // mostrar un total en negativo mientras el cajero escribe.
    expect(lineaTotal(linea({ precio: 1000, descuento: 5000 }))).toBe(0)
  })

  it('la venta por peso devuelve un ENTERO, no un monto con centavos', () => {
    // 0,755 kg x $12.990 = $9.807,45. Tiene que salir 9807 de la función, no
    // 9807.45 para que alguien lo redondee después.
    //
    // Este test estaba mal escrito antes y por eso el bug pasó: envolvía el
    // resultado en `Math.round(...)` y afirmaba sobre el redondeo propio, no
    // sobre lo que devolvía la función. En Chile no hay centavos y el backend
    // rechaza el monto: la venta se emitía y el cobro NO entraba a la caja.
    const it = linea({ precio: 12990, cantidad: 0.755 })
    expect(lineaTotal(it)).toBe(9807)
    expect(Number.isInteger(lineaTotal(it))).toBe(true)
  })

  it('ninguna combinación de peso y precio deja centavos sueltos', () => {
    // Barrido: lo que se cobra SIEMPRE tiene que ser un entero en pesos.
    const pesos = [0.1, 0.255, 0.755, 1.5, 2.333, 12.005]
    const precios = [990, 1290, 2490, 7990, 12990]
    for (const cantidad of pesos) {
      for (const precio of precios) {
        const it = linea({ precio, cantidad })
        expect(Number.isInteger(lineaTotal(it))).toBe(true)
        expect(Number.isInteger(lineaNeto(it))).toBe(true)
        expect(Number.isInteger(lineaIva(it))).toBe(true)
      }
    }
  })

  it('el total de la venta también es entero con varias líneas por peso', () => {
    // Es el monto que viaja al cobro: si no es entero, el backend lo rechaza.
    const items = [
      linea({ precio: 12990, cantidad: 0.755 }),
      linea({ precio: 2490, cantidad: 1.5 }),
      linea({ precio: 990, cantidad: 0.333, tasaIva: '0' }),
    ]
    expect(Number.isInteger(totalVenta(items))).toBe(true)
    expect(Number.isInteger(ivaVenta(items))).toBe(true)
  })
})

describe('totales de la venta', () => {
  const items: LineaPrecio[] = [
    linea({ precio: 12990, cantidad: 0.755 }), // gravada por peso
    linea({ precio: 2490, cantidad: 2 }), // gravada
    linea({ precio: 1000, tasaIva: '0' }), // exenta
  ]

  it('el total de la venta es la suma exacta de las líneas', () => {
    expect(totalVenta(items)).toBe(items.reduce((s, it) => s + lineaTotal(it), 0))
  })

  it('el IVA de la venta es la suma de los IVA por línea, no el IVA del total', () => {
    // No es lo mismo: sumar por línea es lo que hace el backend, y calcularlo
    // sobre el total mezclaría la línea exenta con las gravadas.
    expect(ivaVenta(items)).toBe(items.reduce((s, it) => s + lineaIva(it), 0))
    expect(ivaVenta(items)).not.toBe(Math.round(totalVenta(items) / (1 + 0.19)))
  })

  it('lo exento va aparte y no se le calcula IVA', () => {
    expect(exentoVenta(items)).toBe(1000)
    expect(lineaIva(items[2])).toBe(0)
  })

  it('neto + IVA + exento reconstruye el total de la venta', () => {
    // Es la invariante que tiene que cumplir el DTE: si esto falla, el
    // documento que se manda al SII no cuadra consigo mismo.
    expect(netoVenta(items) + ivaVenta(items) + exentoVenta(items)).toBe(totalVenta(items))
  })

  it('el neto de la venta NO incluye lo exento', () => {
    // EL TICKET DEL 11-08. Una venta mixta: un producto gravado y un renglón
    // libre exento. El papel imprime Exento, Neto e IVA en renglones aparte,
    // así que un neto que además arrastra lo exento lo imprime dos veces.
    //
    //   gravado $1.345 -> neto 1.130 + IVA 215
    //   exento  $2.610 -> va entero a su renglón
    //   total          -> $3.955
    //
    // Sumando TODAS las líneas daba Neto $3.740 ($1.130 + $2.610), que fue lo
    // que salió impreso, y entonces neto + IVA + exento daba $6.565: $2.610 de
    // más sobre un total de $3.955.
    const mixta = [linea({ precio: 1345 }), linea({ precio: 2610, tasaIva: '0' })]
    expect(netoVenta(mixta)).toBe(1130)
    expect(netoVenta(mixta)).not.toBe(mixta.reduce((s, it) => s + lineaNeto(it), 0))
    expect(exentoVenta(mixta)).toBe(2610)
    expect(netoVenta(mixta) + ivaVenta(mixta) + exentoVenta(mixta)).toBe(totalVenta(mixta))
    expect(totalVenta(mixta)).toBe(3955)
  })

  it('sin líneas exentas el neto de la venta es el de todas las líneas', () => {
    // Lo normal en el minimarket: nada cambia para la venta corriente.
    const soloGravadas = [linea({ precio: 2490, cantidad: 3 }), linea({ precio: 990 })]
    expect(netoVenta(soloGravadas)).toBe(soloGravadas.reduce((s, it) => s + lineaNeto(it), 0))
  })

  it('una venta toda exenta no tiene neto: todo va en la casilla exenta', () => {
    const todasExentas = [linea({ precio: 1000, tasaIva: '0' })]
    expect(netoVenta(todasExentas)).toBe(0)
    expect(exentoVenta(todasExentas)).toBe(1000)
  })
})

/** Los mismos casos que el backend: si no coinciden, la bodega cotiza mal. */
describe('precioPorCantidad', () => {
  const LISTA = [
    { desde: 10, precio: 1050 },
    { desde: 50, precio: 980 },
  ]

  it('sin lista cargada manda el precio de siempre', () => {
    expect(precioPorCantidad(undefined, 100)).toBeNull()
  })

  it('debajo del primer escalón no aplica ninguno', () => {
    expect(precioPorCantidad(LISTA, 9)).toBeNull()
  })

  it('llegando al escalón se paga el del escalón', () => {
    expect(precioPorCantidad(LISTA, 10)).toBe(1050)
  })

  it('gana el escalón MÁS ALTO que la cantidad alcanza', () => {
    expect(precioPorCantidad(LISTA, 60)).toBe(980)
  })
})
