import { describe, expect, it } from 'vitest'
import {
  avisoAntesDeAnular,
  CANTIDAD_DE_RENGLON_NUEVO,
  comoSePideElPrecio,
  conOtrosImpuestos,
  totalesDeLaCompraAMano,
  etiquetaDeDocumento,
  lecturaDeCompra,
  lecturaDelVencimiento,
  porPagar,
  sumaDeCompras,
} from './estado-de-compra'

describe('Una factura de compra en la lista', () => {
  it('la pendiente se puede pagar y anular', () => {
    expect(lecturaDeCompra('pendiente')).toEqual({ tono: 'amber', sePuedePagar: true, sePuedeAnular: true })
  })

  it('la pagada ya no ofrece pagar ni anular: son estados finales', () => {
    expect(lecturaDeCompra('pagada')).toEqual({ tono: 'green', sePuedePagar: false, sePuedeAnular: false })
    expect(lecturaDeCompra('anulada')).toMatchObject({ tono: 'red', sePuedePagar: false, sePuedeAnular: false })
  })

  it('la suma no cuenta las anuladas', () => {
    expect(
      sumaDeCompras([
        { estado: 'pagada', total: 47195 },
        { estado: 'pendiente', total: 30602 },
        { estado: 'anulada', total: 10000 },
      ]),
    ).toBe(77797)
  })
})

describe('Antes de anular una compra', () => {
  it('dice que la mercadería sale del stock y el costo vuelve, y qué revisar', () => {
    // Desde el 19-10 el servidor deshace la compra anulada: saca lo que entró
    // y devuelve el costo si esa compra fue el último cambio.
    expect(avisoAntesDeAnular('4512')).toBe(
      'Anular la compra 4512. La deuda deja de contar y la mercadería que entró con ella sale del stock. ' +
        'El costo de esos productos vuelve al de antes si esta compra fue su último cambio. ' +
        'Si esta compra les puso el primer costo, o si después entraron otras, el costo se queda como está: revísalo en Productos.',
    )
  })

  it('no promete volver al costo de antes cuando la compra puso el primero (re-auditoría del 19-10)', () => {
    // El servidor no revierte el primer costo (`era-el-primer-costo`): no hay
    // un antes. El aviso tiene que decir que se queda.
    const aviso = avisoAntesDeAnular('4512')
    expect(aviso).toContain('primer costo')
    expect(aviso).toContain('se queda como está')
  })
})

describe('Abonos y vencimiento', () => {
  it('lo que falta pagar es el saldo de las pendientes, o el total con el servidor de antes', () => {
    expect(
      porPagar([
        { estado: 'pendiente', total: 119000, saldo: 69000 },
        { estado: 'pendiente', total: 30000 },
        { estado: 'pagada', total: 50000, saldo: 0 },
      ]),
    ).toBe(99000)
  })

  it('la pendiente con abonos ya no se ofrece anular', () => {
    expect(lecturaDeCompra('pendiente', 50000).sePuedeAnular).toBe(false)
    expect(lecturaDeCompra('pendiente', 50000).sePuedePagar).toBe(true)
  })

  it('el vencimiento se lee en días', () => {
    expect(lecturaDelVencimiento('2026-10-17', '2026-10-19')).toEqual({ texto: 'vencida hace 2 días', tono: 'error' })
    expect(lecturaDelVencimiento('2026-10-19', '2026-10-19')?.texto).toBe('vence hoy')
    expect(lecturaDelVencimiento('2026-10-22', '2026-10-19')).toEqual({ texto: 'vence en 3 días', tono: 'alerta' })
    expect(lecturaDelVencimiento('2026-12-01', '2026-10-19')).toEqual({ texto: 'vence el 01-12-2026', tono: 'gris' })
    expect(lecturaDelVencimiento(null, '2026-10-19')).toBeNull()
  })
})

describe('Anotar una compra sin errores', () => {
  it('el renglón nuevo no trae un 1 escrito: 24 no puede quedar 124', () => {
    expect(CANTIDAD_DE_RENGLON_NUEVO).toBe('')
  })

  it('con factura el precio se pide neto, sin IVA', () => {
    expect(comoSePideElPrecio('factura').etiqueta).toBe('Precio neto c/u')
    expect(comoSePideElPrecio('factura').ayuda).toBe('Sin IVA')
    expect(comoSePideElPrecio('factura').desglosaIva).toBe(true)
  })

  it('con boleta o sin papel no se habla de neto: es costo entero', () => {
    for (const tipo of ['boleta', 'sin_documento']) {
      const p = comoSePideElPrecio(tipo)
      expect(`${p.etiqueta} ${p.ayuda} ${p.nota}`).not.toMatch(/neto|sin iva/i)
      expect(p.desglosaIva).toBe(false)
    }
  })

  it('la boleta sin número no se llama "null" al pagarla', () => {
    expect(etiquetaDeDocumento({ numeroDocumento: null, tipoDocumento: 'boleta' })).toBe('Boleta sin número')
    expect(etiquetaDeDocumento({ numeroDocumento: 'F-123', tipoDocumento: 'factura' })).toBe('F-123')
    // La exenta tiene su propia numeración: sin decirlo, la 120 exenta y la
    // factura 120 del mismo proveedor se veían iguales en la lista.
    expect(etiquetaDeDocumento({ numeroDocumento: '120', tipoDocumento: 'factura_exenta' })).toBe('120 exenta')
  })
})

describe('los totales de la compra anotada a mano', () => {
  const pisco = { cantidad: '1', precioUnitario: '10000', tasaIva: '19' as const, codigoIla: '24' as const }

  it('el pisco de $10.000 neto: neto, IVA, impuesto a las bebidas aparte y total', () => {
    expect(totalesDeLaCompraAMano([pisco], 'factura')).toEqual({
      neto: 10_000,
      // El IVA sale del neto solo, nunca sobre el impuesto (serían 2.498).
      iva: 1_900,
      ila: [{ codigo: '24', base: 10_000, calculado: 3_150, monto: 3_150, corregido: false }],
      total: 15_050,
    })
  })

  it('el total corregido a mano entra al total', () => {
    expect(totalesDeLaCompraAMano([pisco], 'factura', { '24': 3_151 }).total).toBe(15_051)
  })

  it('con boleta no se suma: ya viene adentro del precio', () => {
    const t = totalesDeLaCompraAMano([{ ...pisco, precioUnitario: '15050' }], 'boleta')
    expect(t).toEqual({ neto: 15_050, iva: 0, ila: [], total: 15_050 })
  })

  it('lo que no paga se suma como siempre', () => {
    expect(totalesDeLaCompraAMano([{ ...pisco, codigoIla: null }], 'factura').total).toBe(11_900)
  })
})

describe('por qué neto más IVA no da el total', () => {
  it('si todo es impuesto a las bebidas, lo dice con su nombre', () => {
    expect(conOtrosImpuestos({ otrosImpuestos: 18_901, ilaPorCodigo: [{ monto: 18_901 }] })).toBe(
      'con $18.901 de impuesto a las bebidas',
    )
  })

  it('si hay algo más, o es una compra antigua sin detalle, queda el nombre general', () => {
    expect(conOtrosImpuestos({ otrosImpuestos: 5_000, ilaPorCodigo: [{ monto: 4_000 }] })).toBe(
      'con $5.000 de otros impuestos',
    )
    expect(conOtrosImpuestos({ otrosImpuestos: 5_000 })).toBe('con $5.000 de otros impuestos')
  })
})

describe('La nota de crédito del proveedor', () => {
  it('se nombra como nota, resta en la suma y no se paga ni se anula', () => {
    expect(etiquetaDeDocumento({ numeroDocumento: '311', tipoDocumento: 'nota_credito' })).toBe('Nota de crédito 311')
    expect(
      sumaDeCompras([
        { estado: 'pendiente', total: 11900, tipoDocumento: 'factura' },
        { estado: 'aplicada', total: 2380, tipoDocumento: 'nota_credito' },
      ]),
    ).toBe(9520)
    expect(lecturaDeCompra('aplicada')).toMatchObject({ sePuedePagar: false, sePuedeAnular: false })
  })

  it('lleva sus precios netos y su IVA aparte, como la factura', () => {
    expect(comoSePideElPrecio('nota_credito').desglosaIva).toBe(true)
    expect(
      totalesDeLaCompraAMano([{ cantidad: '2', precioUnitario: '1000', tasaIva: '19', codigoIla: null }], 'nota_credito'),
    ).toMatchObject({ neto: 2000, iva: 380, total: 2380 })
  })
})

