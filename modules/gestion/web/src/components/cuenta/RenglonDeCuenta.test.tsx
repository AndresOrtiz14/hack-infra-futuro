import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RenglonDeCuenta, type ItemDeCuenta } from './RenglonDeCuenta'

/**
 * EL RENGLÓN DE LA CUENTA ESCRIBE LOS NÚMEROS COMO EN CHILE.
 *
 * Se dibuja con `renderToStaticMarkup`, sin navegador. Lo que se prueba es lo
 * que el cajero ve y lo que el teclado del celular le ofrece: el campo de
 * kilos era un `type="number"` que botaba la coma, y el medio kilo de pan se
 * cobró como 105 kg (boleta de $2.521.200).
 */

const PAN: ItemDeCuenta = {
  id: 'pan-1',
  productoId: 'pan',
  descripcion: 'Pan batido',
  precio: 2400,
  tasaIva: '19',
  cantidad: 0.5,
  descuento: 0,
  unidad: 'kg',
}

function renglon(item: ItemDeCuenta, sePesa: boolean): string {
  return renderToStaticMarkup(
    createElement(RenglonDeCuenta, {
      item,
      promo: null,
      sePesa,
      paso: sePesa ? 0.1 : 1,
      onCantidad: () => {},
      onQuitar: () => {},
      onRebaja: () => {},
    }),
  )
}

/** El `<input>` que tiene esa etiqueta, tal cual quedó dibujado. */
function campo(html: string, etiqueta: string): string {
  const encontrado = html.match(new RegExp(`<input[^>]*aria-label="${etiqueta}"[^>]*>`))
  expect(encontrado, `no hay un campo "${etiqueta}"`).not.toBeNull()
  return encontrado?.[0] ?? ''
}

describe('el renglón de la cuenta', () => {
  it('el medio kilo de pan se ve "0,5", con coma', () => {
    const kilos = campo(renglon(PAN, true), 'Cantidad en kg')
    expect(kilos).toContain('value="0,5"')
  })

  it('el campo de kilos no es numérico del navegador: acepta la coma y abre el teclado con decimales', () => {
    const kilos = campo(renglon(PAN, true), 'Cantidad en kg')
    expect(kilos).not.toContain('type="number"')
    expect(kilos).toContain('inputMode="decimal"')
  })

  it('kilo y cuarto se ve "1,25"', () => {
    const kilos = campo(renglon({ ...PAN, cantidad: 1.25 }, true), 'Cantidad en kg')
    expect(kilos).toContain('value="1,25"')
  })

  it('lo que se vende por unidad sigue viéndose entero', () => {
    const unidades = campo(renglon({ ...PAN, unidad: 'un', cantidad: 3 }, false), 'Cantidad')
    expect(unidades).toContain('value="3"')
  })

  it('un descuento de mil pesos se ve "1.000", con punto de miles', () => {
    const html = renglon({ ...PAN, cantidad: 2, descuento: 1000 }, true)
    const rebaja = campo(html, 'Descuento en pesos para Pan batido')
    expect(rebaja).toContain('value="1.000"')
    expect(rebaja).not.toContain('type="number"')
  })
})
