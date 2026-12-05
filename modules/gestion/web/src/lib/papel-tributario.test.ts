import { describe, expect, it } from 'vitest'
import {
  direccionDeConsulta,
  folioDelPapel,
  lineaDelPapel,
  medioDelPapel,
  piezasDelPapel,
  renglonDeCantidad,
  renglonesDelPago,
} from './papel-tributario'

/**
 * EL PAPEL QUE SE LLEVA EL CLIENTE.
 *
 * Lo que el SII exige impreso en la boleta sale de su formato de boletas
 * electrónicas (versión 4.00, columna "I"): el tipo de documento en palabras, el
 * folio, la fecha, el RUT y la razón social del emisor, el detalle, el IVA, el
 * total y la leyenda "Verifique en www.sii.cl". El timbre en el papel es opcional
 * desde el 1 de enero de 2026 (Res. Ex. SII N° 207, de 2025).
 */
describe('El papel de una venta', () => {
  const boleta = { tipoDocumento: 'boleta', tipoDte: 39, folio: 1234, correlativo: 42 }

  it('la boleta sale con el nombre que le da el SII, no con "BOLETA" a secas', () => {
    expect(piezasDelPapel(boleta).titulo).toBe('BOLETA ELECTRÓNICA')
  })

  it('cada tipo de documento con su nombre', () => {
    const titulo = (tipoDte: number, tipoDocumento = 'boleta') =>
      piezasDelPapel({ ...boleta, tipoDocumento, tipoDte }).titulo

    expect(titulo(41)).toBe('BOLETA NO AFECTA O EXENTA ELECTRÓNICA')
    expect(titulo(33, 'factura')).toBe('FACTURA ELECTRÓNICA')
    expect(titulo(34, 'factura')).toBe('FACTURA NO AFECTA O EXENTA ELECTRÓNICA')
  })

  it('el número de la boleta es el folio, nunca el correlativo interno', () => {
    expect(piezasDelPapel(boleta).numero).toBe('N° 1234')
    expect(piezasDelPapel({ ...boleta, folio: null }).numero).toBeNull()
  })

  it('SIN TIMBRE IGUAL ES BOLETA: lleva el folio y la leyenda para verificarla', () => {
    // Es el caso de todos los días en el mostrador: el timbre se arma después,
    // y desde la Res. 207 el papel ya no lo necesita.
    const piezas = piezasDelPapel({ ...boleta, timbrePng: null })

    expect(piezas.conTimbre).toBe(false)
    expect(piezas.conLeyendaSii).toBe(true)
    expect(piezas.folioPendiente).toBe(false)
  })

  it('si el timbre ya existe, va impreso', () => {
    const piezas = piezasDelPapel({ ...boleta, timbrePng: 'blob:timbre' })

    expect(piezas.conTimbre).toBe(true)
    expect(piezas.conLeyendaSii).toBe(true)
  })

  it('sin folio no se hace pasar por boleta: avisa que está pendiente y no manda a verificar nada', () => {
    const piezas = piezasDelPapel({ ...boleta, tipoDte: null, folio: null, timbrePng: 'blob:timbre' })

    expect(piezas.folioPendiente).toBe(true)
    expect(piezas.conTimbre).toBe(false)
    expect(piezas.conLeyendaSii).toBe(false)
  })

  it('SIN FOLIO EL PAPEL NO DICE BOLETA: ni en el título ni como documento emitido', () => {
    const piezas = piezasDelPapel({ ...boleta, tipoDte: 39, folio: null })

    expect(piezas.titulo).toBe('COMPROBANTE DE VENTA')
    expect(piezas.titulo).not.toMatch(/BOLETA/)
    expect(piezas.noValidoComo).toBe('boleta')
    expect(piezasDelPapel({ ...boleta, tipoDocumento: 'factura', tipoDte: null, folio: null }).noValidoComo).toBe('factura')
  })

  it('con folio es lo que dice ser', () => {
    expect(piezasDelPapel(boleta).noValidoComo).toBeNull()
  })

  it('SI FISCAL NO CONTESTÓ, el papel usa el folio que la venta ya trae: no dice "No válido como boleta" sobre una boleta con folio', () => {
    // La consulta a fiscal nunca falla hacia afuera: al cortarse el wifi devuelve
    // null, igual que una venta que de verdad quedó sin folio.
    const venta = { folio: null, folioAsignado: 90062 }
    expect(folioDelPapel(null, venta)).toBe(90062)
    expect(piezasDelPapel({ ...boleta, folio: folioDelPapel(null, venta) }).noValidoComo).toBeNull()
    // Lo que contesta fiscal manda, y el folio que el SII ya aceptó va primero que el asignado.
    expect(folioDelPapel(90063, venta)).toBe(90063)
    expect(folioDelPapel(undefined, { folio: 500, folioAsignado: 90062 })).toBe(500)
    // Y la venta que de verdad no tiene folio sigue sin tenerlo.
    expect(folioDelPapel(null, { folio: null, folioAsignado: null })).toBeNull()
    expect(folioDelPapel(null, {})).toBeNull()
  })

  it('el comprobante interno sigue diciendo lo que es', () => {
    const piezas = piezasDelPapel({ tipoDocumento: 'ticket', folio: null, correlativo: 7 })

    expect(piezas).toEqual({
      titulo: 'COMPROBANTE INTERNO',
      noValidoComo: null,
      numero: 'N° 7',
      folioPendiente: false,
      queFaltaDelFolio: null,
      conTimbre: false,
      conLeyendaSii: false,
    })
  })
})

describe('Una línea reimpresa', () => {
  const bebida = { descripcion: 'Bebida 1,5 L', cantidad: 2, precioUnitario: 1261, precioUnitarioBruto: 1500, subtotal: 2101 }

  it('CON REBAJA VALE LO QUE SE PAGÓ, y la rebaja queda a la vista', () => {
    // Sin restarla, el papel mostraba $3.000 en la línea y $2.500 en el total.
    const linea = lineaDelPapel({ ...bebida, descuento: 500 })

    expect(linea.total).toBe(2500)
    expect(linea.descuento).toBe(500)
  })

  it('sin rebaja es el precio de góndola por la cantidad', () => {
    expect(lineaDelPapel(bebida)).toMatchObject({ precioUnitario: 1500, descuento: 0, total: 3000 })
  })

  it('una línea vieja sin precio bruto cae al subtotal, que es lo único que hay', () => {
    expect(lineaDelPapel({ ...bebida, precioUnitarioBruto: null }).total).toBe(2101)
  })
})

describe('El renglón de la cantidad', () => {
  it('LO QUE SE VENDE POR KILO VA CON COMA Y CON SU UNIDAD: "0.5" se lee como quinientos', () => {
    expect(renglonDeCantidad({ cantidad: 0.5, unidad: 'kg', precioUnitario: 11990 })).toBe('  0,5 kg x $11.990')
  })

  it('lo que va por unidad no lleva unidad al lado', () => {
    expect(renglonDeCantidad({ cantidad: 2, unidad: 'un', precioUnitario: 1500 })).toBe('  2 x $1.500')
  })

  it('LA REIMPRESIÓN CONSERVA LA UNIDAD de la venta', () => {
    const jamon = { descripcion: 'Jamón pierna', cantidad: 0.5, precioUnitario: 10076, precioUnitarioBruto: 11990, subtotal: 5038 }
    expect(renglonDeCantidad(lineaDelPapel({ ...jamon, unidadMedida: 'kg' }))).toBe('  0,5 kg x $11.990')
  })
})

describe('Con qué se pagó, en la reimpresión', () => {
  it('EL FIADO REIMPRESO SIGUE DICIENDO QUE ES FIADO, aunque no tenga cobro', () => {
    expect(medioDelPapel({ medioPago: null, formaPago: 'credito' })).toBe('fiado')
  })

  it('con cobro manda el medio con que entró la plata', () => {
    expect(medioDelPapel({ medioPago: 'debito', formaPago: 'contado' })).toBe('debito')
  })

  it('una venta al contado sin cobro no inventa medio', () => {
    expect(medioDelPapel({ medioPago: null, formaPago: 'contado' })).toBeUndefined()
  })
})

describe('el pago en el papel cuadra a la vista', () => {
  it('en efectivo, el redondeo va en su renglón y el vuelto sale del monto redondeado', () => {
    expect(renglonesDelPago({ medioPago: 'efectivo', total: 1234, paga: 2000 })).toEqual([
      { izq: 'Redondeo', der: '-$4' },
      { izq: 'A pagar en efectivo', der: '$1.230', fuerte: true },
      { izq: 'Paga con', der: '$2.000' },
      { izq: 'Vuelto', der: '$770' },
    ])
  })

  it('cuando redondea para arriba, el renglón suma', () => {
    expect(renglonesDelPago({ medioPago: 'efectivo', total: 1236 })[0]).toEqual({ izq: 'Redondeo', der: '+$4' })
  })

  it('sin diferencia, no hay renglón de redondeo; con tarjeta, nada', () => {
    expect(renglonesDelPago({ medioPago: 'efectivo', total: 1230, paga: 1230 })).toEqual([
      { izq: 'Paga con', der: '$1.230' },
      { izq: 'Vuelto', der: '$0' },
    ])
    expect(renglonesDelPago({ medioPago: 'debito', total: 1234 })).toEqual([])
  })
})

describe('dónde se consulta la boleta sin escanear', () => {
  it('es la dirección corta del enlace del QR', () => {
    expect(direccionDeConsulta('https://higestio.com/boleta/0b6c3c1e-1111-4222-8333-444455556666')).toBe('higestio.com/boleta')
  })

  it('sin enlace no se imprime nada', () => {
    expect(direccionDeConsulta(null)).toBeNull()
    expect(direccionDeConsulta('no es un enlace')).toBeNull()
  })
})

/**
 * EL PAPEL DE LA VENTA CON BOLETA PENDIENTE (H7 del 03-12-2026): se vendió sin
 * folios. Es el comprobante provisorio: no se llama boleta, dice "No válido
 * como boleta" y cuándo sale la de verdad.
 */
describe('El papel de una venta con boleta pendiente', () => {
  const pendiente = { tipoDocumento: 'boleta', tipoDte: null, folio: null, correlativo: 42, boletaPendiente: true }

  it('no se llama boleta y dice que la boleta sale cuando el negocio cargue folios', () => {
    const piezas = piezasDelPapel(pendiente)
    expect(piezas.titulo).toBe('COMPROBANTE DE VENTA')
    expect(piezas.noValidoComo).toBe('boleta')
    expect(piezas.queFaltaDelFolio).toBe('Tu boleta se emite cuando el negocio cargue folios')
    expect(piezas.conLeyendaSii).toBe(false)
  })

  it('la boleta que espera su folio sigue diciendo "Folio del SII pendiente", y con folio nada', () => {
    expect(piezasDelPapel({ ...pendiente, boletaPendiente: false }).queFaltaDelFolio).toBe('Folio del SII pendiente')
    expect(piezasDelPapel({ ...pendiente, folio: 77 }).queFaltaDelFolio).toBeNull()
    expect(piezasDelPapel({ ...pendiente, tipoDocumento: 'ticket' }).queFaltaDelFolio).toBeNull()
  })
})
