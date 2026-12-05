import { describe, expect, it } from 'vitest'
import { leerEtiquetaDeBalanza, renglonDeEtiqueta } from './balanza'

/**
 * La etiqueta de la balanza evita el error más caro del mostrador que pesa: el
 * cajero mirando la pantalla y tipeando la coma en el lugar equivocado.
 *
 * Los códigos de acá son etiquetas válidas, con su dígito verificador: hasta el
 * 22-10-2026 las pruebas usaban códigos inventados con la forma que esperaba el
 * mostrador, y por eso nunca vieron que la balanza de fábrica no se leía.
 */
describe('etiqueta de balanza', () => {
  // Una marraqueta de 0,640 kg a $2.590 el kilo: $1.658.
  const MARRAQUETA_CON_PESO = '2000012006401' // 20 00012 00640 1
  const MARRAQUETA_CON_PRECIO = '2000012016585' // 20 00012 01658 5

  describe('como sale de fábrica la mayoría: dos dígitos fijos', () => {
    it('lee el producto y el peso', () => {
      const etiqueta = leerEtiquetaDeBalanza(MARRAQUETA_CON_PESO, 'peso', 2)

      expect(etiqueta?.codigoProducto).toBe('00012')
      expect(etiqueta?.peso).toBeCloseTo(0.64, 3)
      expect(etiqueta?.precio).toBeNull()
    })

    it('lee el producto y el precio cuando la balanza imprime el total', () => {
      const etiqueta = leerEtiquetaDeBalanza(MARRAQUETA_CON_PRECIO, 'precio', 2)

      expect(etiqueta?.codigoProducto).toBe('00012')
      expect(etiqueta?.precio).toBe(1658)
      expect(etiqueta?.peso).toBeNull()
    })

    it('leída con la regla de un dígito, se corre todo un lugar', () => {
      // Es lo que pasaba antes: buscaba el producto 00001 y pesaba 20,064 kg.
      // Por eso la forma la elige el dueño probando una etiqueta, no el sistema.
      const etiqueta = leerEtiquetaDeBalanza(MARRAQUETA_CON_PESO, 'peso', 1)

      expect(etiqueta?.codigoProducto).toBe('00001')
      expect(etiqueta?.peso).toBeCloseTo(20.064, 3)
    })
  })

  describe('la forma de un dígito fijo y uno de relleno', () => {
    it('lee el producto y el peso: 01234 son 1,234 kg', () => {
      const etiqueta = leerEtiquetaDeBalanza('2001230123406', 'peso', 1)

      expect(etiqueta?.codigoProducto).toBe('00123')
      expect(etiqueta?.peso).toBeCloseTo(1.234, 3)
    })

    it('lee el precio', () => {
      expect(leerEtiquetaDeBalanza('2001230123406', 'precio', 1)?.precio).toBe(1234)
    })
  })

  it('sin formato configurado NO interpreta nada', () => {
    // El negocio que no pesa escanea códigos que empiezan con 2 y no le puede
    // pasar que el sistema les invente un peso.
    expect(leerEtiquetaDeBalanza(MARRAQUETA_CON_PESO, null, 2)).toBeNull()
  })

  it('un código que no empieza con 2 no es una etiqueta', () => {
    expect(leerEtiquetaDeBalanza('7801234567894', 'peso', 2)).toBeNull()
  })

  it('un código más corto no es una etiqueta, aunque empiece con 2', () => {
    // Es un código inventado por el comerciante, y leerlo como etiqueta le
    // cobraría un peso arbitrario a un cliente real.
    expect(leerEtiquetaDeBalanza('2001230', 'peso', 2)).toBeNull()
  })

  it('con el verificador que no cuadra no es una etiqueta', () => {
    // Un número cambiado al tipearla o una etiqueta arrugada: mejor que el
    // cajero la vuelva a pasar a cobrar un peso que nadie pesó.
    expect(leerEtiquetaDeBalanza('2000012006402', 'peso', 2)).toBeNull()
  })

  it('la etiqueta con el valor en cero se descarta', () => {
    // Está mal impresa: cobrar $0 o pesar 0 kg no es una venta, es un error.
    expect(leerEtiquetaDeBalanza('2001230000004', 'peso', 1)).toBeNull()
  })

  it('acepta espacios alrededor: la pistola a veces los agrega', () => {
    expect(leerEtiquetaDeBalanza(`  ${MARRAQUETA_CON_PESO}  `, 'peso', 2)?.peso).toBeCloseTo(0.64, 3)
  })

  describe('el renglón que arma', () => {
    const totalDelRenglon = (r: { cantidad: number; precio: number; descuento: number }) =>
      Math.round(r.cantidad * r.precio) - r.descuento

    it('con el peso: esos kilos al precio por kilo', () => {
      const etiqueta = leerEtiquetaDeBalanza(MARRAQUETA_CON_PESO, 'peso', 2)!
      const renglon = renglonDeEtiqueta(etiqueta, 2590, true)

      expect(renglon).toEqual({ cantidad: 0.64, precio: 2590, descuento: 0, porPeso: true })
      expect(totalDelRenglon(renglon)).toBe(1658)
    })

    it('con el precio: cobra el total exacto y el stock baja los kilos, no un kilo entero', () => {
      const etiqueta = leerEtiquetaDeBalanza(MARRAQUETA_CON_PRECIO, 'precio', 2)!
      const renglon = renglonDeEtiqueta(etiqueta, 2590, true)

      expect(renglon.cantidad).toBeCloseTo(0.64, 3)
      expect(renglon.porPeso).toBe(true)
      expect(renglon.descuento).toBeGreaterThanOrEqual(0)
      expect(totalDelRenglon(renglon)).toBe(1658)
    })

    it('con el precio, el total queda exacto aunque los kilos no den redondos', () => {
      // $3.500 de queso a $11.990 el kilo son 0,2919... kg.
      const etiqueta = leerEtiquetaDeBalanza('2000034035007', 'precio', 2)!
      const renglon = renglonDeEtiqueta(etiqueta, 11990, true)

      expect(renglon.cantidad).toBeCloseTo(0.292, 3)
      expect(renglon.descuento).toBeGreaterThanOrEqual(0)
      expect(totalDelRenglon(renglon)).toBe(3500)
    })

    it('lo que no se pesa entra de a uno con el total de la etiqueta', () => {
      // Una bandeja de precio fijo con etiqueta: no hay kilos que descontar.
      const etiqueta = leerEtiquetaDeBalanza(MARRAQUETA_CON_PRECIO, 'precio', 2)!

      expect(renglonDeEtiqueta(etiqueta, 2590, false)).toEqual({
        cantidad: 1,
        precio: 1658,
        descuento: 0,
        porPeso: false,
      })
    })
  })
})
