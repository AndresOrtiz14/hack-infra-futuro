import { describe, expect, it } from 'vitest'
import {
  admiteDecimales,
  avisoEnElDesplegable,
  borradorDelPedido,
  codigoDeReferencia,
  formasDeDevolver,
  leerCantidad,
  lineasDeLaNota,
  montoQueSeDevuelve,
  porQueNoAdmiteNota,
  queHacerConLosBorradores,
  saldoPorDevolver,
  type BorradorGuardado,
  type LineaVendida,
  type PedidoDeNota,
  type VentaADevolver,
} from './nota-de-credito'

/** Pan batido por kilo, 1,2 kg a $2.490 el kilo: $2.988. */
const pan: LineaVendida = {
  id: 'l-pan',
  productoId: 'p-pan',
  descripcion: 'Pan batido',
  cantidad: 1.2,
  unidadMedida: 'kg',
  precioUnitario: 2092,
  precioUnitarioBruto: 2490,
  tasaIva: 19,
  descuento: 0,
}

/** Seis cervezas con la promo "6 por $6.000" sobre $1.165 c/u: $6.990 de lista, $6.000 cobrados. */
const cervezas: LineaVendida = {
  id: 'l-cerveza',
  productoId: 'p-cerveza',
  descripcion: 'Cerveza lata',
  cantidad: 6,
  unidadMedida: 'un',
  precioUnitario: 979,
  precioUnitarioBruto: 1165,
  tasaIva: 19,
  descuento: 990,
}

/** Huevos, exentos: 1 bandeja a $4.500. */
const huevos: LineaVendida = {
  id: 'l-huevos',
  productoId: 'p-huevos',
  descripcion: 'Huevos bandeja',
  cantidad: 1,
  unidadMedida: 'un',
  precioUnitario: 4500,
  precioUnitarioBruto: 4500,
  tasaIva: 0,
  descuento: 0,
}

function venta(parcial: Partial<VentaADevolver> = {}): VentaADevolver {
  return {
    id: 'v-816',
    tipoDocumento: 'boleta',
    estado: 'congelada',
    formaPago: 'contado',
    acreditado: 0,
    totales: { total: 6000 },
    lineas: [cervezas],
    ...parcial,
  }
}

describe('lo vendido por kilo se puede devolver', () => {
  it('medio kilo escrito con coma es medio kilo', () => {
    expect(leerCantidad('0,5', true)).toBe(0.5)
    expect(leerCantidad('1,25', true)).toBe(1.25)
  })

  it('el punto del teclado de la tablet también sirve de coma', () => {
    expect(leerCantidad('0.5', true)).toBe(0.5)
  })

  it('a medio escribir se deja seguir, y vacío es cero', () => {
    expect(leerCantidad('0,', true)).toBe(0)
    expect(leerCantidad('', true)).toBe(0)
  })

  it('lo que no es una cantidad no se acepta', () => {
    expect(leerCantidad('abc', true)).toBeNull()
    expect(leerCantidad('1,2,3', true)).toBeNull()
    expect(leerCantidad('0,1234', true)).toBeNull()
  })

  it('lo que se vende por unidad no se devuelve en pedazos', () => {
    expect(admiteDecimales(pan)).toBe(true)
    expect(admiteDecimales(cervezas)).toBe(false)
    expect(leerCantidad('0,5', false)).toBeNull()
    expect(leerCantidad('2', false)).toBe(2)
  })

  it('medio kilo de pan acredita medio kilo, con su unidad en la nota', () => {
    const v = venta({ lineas: [pan], totales: { total: 2988 } })
    expect(montoQueSeDevuelve(pan, 0.5)).toBe(1245)
    const [linea] = lineasDeLaNota(v, { 'l-pan': 0.5 })
    expect(linea).toMatchObject({ cantidad: 0.5, precioUnitarioBruto: 2490, unidadMedida: 'kg', tasaIva: '19' })
  })
})

describe('el casco que vuelve (24-10-2026)', () => {
  it('la devolución del casco sigue siendo garantía de envase, sin IVA', () => {
    const casco: LineaVendida = {
      id: 'l-casco',
      productoId: null,
      descripcion: 'Envase en garantía (Cerveza retornable 1 L)',
      cantidad: 2,
      unidadMedida: 'un',
      precioUnitario: 300,
      precioUnitarioBruto: 300,
      tasaIva: 0,
      descuento: 0,
      garantiaEnvase: true,
    }
    const [linea] = lineasDeLaNota(venta({ lineas: [casco], totales: { total: 600 } }), { 'l-casco': 2 })
    expect(linea).toMatchObject({ cantidad: 2, precioUnitarioBruto: 300, tasaIva: '0', garantiaEnvase: true })
    // Una línea cualquiera no lo lleva.
    expect(lineasDeLaNota(venta(), { 'l-cerveza': 1 })[0]).not.toHaveProperty('garantiaEnvase')
  })
})

describe('se devuelve lo que de verdad se cobró', () => {
  it('con promoción, devolver todo acredita lo cobrado y no el precio de lista', () => {
    expect(montoQueSeDevuelve(cervezas, 6)).toBe(6000)
    const [linea] = lineasDeLaNota(venta(), { 'l-cerveza': 6 })
    // La rebaja viaja entera: la nota suma lo mismo que la boleta, peso a peso.
    expect(linea).toMatchObject({ cantidad: 6, precioUnitarioBruto: 1165, descuento: 990 })
  })

  it('con promoción, devolver una parte lleva su parte de la rebaja', () => {
    // 2 de 6: $2.330 de lista menos un tercio de la rebaja ($330).
    expect(montoQueSeDevuelve(cervezas, 2)).toBe(2000)
    expect(lineasDeLaNota(venta(), { 'l-cerveza': 2 })[0]).toMatchObject({ cantidad: 2, descuento: 330 })
  })

  it('devolviendo de a poco no se acredita más de lo que pagó', () => {
    const conRebajaImpar: LineaVendida = { ...cervezas, cantidad: 3, descuento: 1000 } // 3.495 - 1.000 = 2.495
    const porPartes = [1, 1, 1].reduce((s, c) => s + montoQueSeDevuelve(conRebajaImpar, c), 0)
    expect(porPartes).toBeLessThanOrEqual(montoQueSeDevuelve(conRebajaImpar, 3))
  })

  it('lo exento se acredita exento', () => {
    const v = venta({ lineas: [huevos], totales: { total: 4500 } })
    expect(montoQueSeDevuelve(huevos, 1)).toBe(4500)
    expect(lineasDeLaNota(v, { 'l-huevos': 1 })[0]).toMatchObject({ tasaIva: '0' })
    expect(lineasDeLaNota(v, { 'l-huevos': 1 })[0]).not.toHaveProperty('descuento')
  })

  it('lo que no se devuelve no va en la nota', () => {
    const v = venta({ lineas: [cervezas, huevos], totales: { total: 10500 } })
    expect(lineasDeLaNota(v, { 'l-cerveza': 0, 'l-huevos': 1 }).map((l) => l.descripcion)).toEqual([
      'Huevos bandeja',
    ])
  })
})

describe('qué le dice la nota al SII', () => {
  it('devolver todo anula la boleta', () => {
    expect(codigoDeReferencia(venta(), { 'l-cerveza': 6 })).toBe('anula')
  })

  it('devolver una parte corrige los montos, no anula la boleta', () => {
    expect(codigoDeReferencia(venta(), { 'l-cerveza': 2 })).toBe('corrige_montos')
    const v = venta({ lineas: [cervezas, huevos], totales: { total: 10500 } })
    expect(codigoDeReferencia(v, { 'l-cerveza': 6, 'l-huevos': 0 })).toBe('corrige_montos')
  })

  it('lo que queda después de una devolución anterior también corrige montos', () => {
    expect(codigoDeReferencia(venta({ acreditado: 2000 }), { 'l-cerveza': 6 })).toBe('corrige_montos')
  })
})

describe('cómo se le devuelve la plata', () => {
  it('en una venta fiada, por defecto se rebaja lo que debe', () => {
    const formas = formasDeDevolver({ formaPago: 'credito' }, { esConsumidorFinal: false })
    expect(formas.porDefecto).toBe('a_favor')
    expect(formas.opciones.map((o) => o.id)).toContain('efectivo')
  })

  it('en la boleta de mostrador no se ofrece dejar saldo a favor', () => {
    const formas = formasDeDevolver({ formaPago: 'contado' }, { esConsumidorFinal: true })
    expect(formas.porDefecto).toBe('efectivo')
    expect(formas.opciones.map((o) => o.id)).toEqual(['efectivo'])
  })

  it('mientras no se sabe quién es el cliente, solo lo seguro', () => {
    expect(formasDeDevolver({ formaPago: 'contado' }, undefined).opciones.map((o) => o.id)).toEqual(['efectivo'])
  })

  it('un cliente con nombre que pagó puede quedar con saldo a favor', () => {
    const formas = formasDeDevolver({ formaPago: 'contado' }, { esConsumidorFinal: false })
    expect(formas.porDefecto).toBe('efectivo')
    expect(formas.opciones.map((o) => o.id)).toEqual(['efectivo', 'a_favor'])
  })

  /**
   * LA PLATA VUELVE POR DONDE ENTRÓ (A8 del PRD del cobro integrado). Devolver
   * en efectivo una venta que entró por la máquina deja el cajón corto y la
   * cuenta de tarjeta intacta.
   */
  it('la venta pagada con tarjeta se devuelve a la tarjeta, no del cajón', () => {
    for (const medioPago of ['debito', 'credito']) {
      const formas = formasDeDevolver({ formaPago: 'contado', medioPago }, { esConsumidorFinal: true })
      expect(formas.porDefecto).toBe('tarjeta')
      expect(formas.opciones[0]?.ayuda).toBe(
        'Anula el cobro en la máquina de tarjetas con la misma tarjeta; acá queda registrado.',
      )
      // El efectivo queda a mano: a veces sí se devuelve del cajón un débito.
      expect(formas.opciones.map((o) => o.id)).toEqual(['tarjeta', 'efectivo'])
    }
  })

  it('con tarjeta y cliente con nombre, el saldo a favor también está', () => {
    const formas = formasDeDevolver({ formaPago: 'contado', medioPago: 'debito' }, { esConsumidorFinal: false })
    expect(formas.opciones.map((o) => o.id)).toEqual(['tarjeta', 'efectivo', 'a_favor'])
  })

  it('en efectivo o por transferencia se devuelve en efectivo, como siempre', () => {
    expect(formasDeDevolver({ formaPago: 'contado', medioPago: 'efectivo' }, undefined).porDefecto).toBe('efectivo')
    expect(formasDeDevolver({ formaPago: 'contado', medioPago: 'transferencia' }, undefined).porDefecto).toBe(
      'efectivo',
    )
  })

  it('mientras no se sabe con qué se pagó, la venta con tarjeta se ve como una al contado', () => {
    // `medioPago` solo viene en el detalle: la pantalla no emite hasta tenerlo.
    expect(formasDeDevolver({ formaPago: 'contado' }, undefined).porDefecto).toBe('efectivo')
  })
})

describe('las ventas que no admiten nota lo dicen antes', () => {
  it('la boleta que el SII todavía no acepta', () => {
    const v = venta({ estado: 'emitida' })
    expect(porQueNoAdmiteNota(v)).toContain('El SII todavía no acepta esta boleta')
    expect(avisoEnElDesplegable(v)).toBe('esperando al SII')
  })

  it('la venta ya devuelta entera', () => {
    const v = venta({ acreditado: 6000 })
    expect(saldoPorDevolver(v)).toBe(0)
    expect(porQueNoAdmiteNota(v)).toContain('ya se devolvió entera')
    expect(avisoEnElDesplegable(v)).toBe('ya devuelta')
  })

  it('el comprobante interno no espera al SII', () => {
    expect(porQueNoAdmiteNota(venta({ tipoDocumento: 'ticket', estado: 'emitida' }))).toBeNull()
  })

  it('sin folios de nota de crédito la boleta no admite nota, y lo dice antes de devolver el dinero', () => {
    const v = venta({})
    expect(porQueNoAdmiteNota(v, { faltan: true })).toContain('No te quedan folios de nota de crédito')
    expect(porQueNoAdmiteNota(v, { faltan: true })).toContain('No devuelvas el dinero')
    expect(porQueNoAdmiteNota(v, { faltan: false })).toBeNull()
  })

  it('el comprobante interno no necesita folios', () => {
    expect(porQueNoAdmiteNota(venta({ tipoDocumento: 'ticket', estado: 'emitida' }), { faltan: true })).toBeNull()
  })

  it('la boleta aceptada y con saldo sí admite nota', () => {
    const v = venta({ acreditado: 2000 })
    expect(porQueNoAdmiteNota(v)).toBeNull()
    expect(saldoPorDevolver(v)).toBe(4000)
  })
})

/**
 * REINTENTAR UNA NOTA QUE NO SALIÓ. El caso en vivo: la pantalla decía
 * "parcial, a favor, $1.590" y el sistema emitió el borrador anterior por
 * $7.440 en efectivo.
 */
describe('al reintentar, el borrador viejo se reusa solo si es lo mismo', () => {
  const todoEnEfectivo: PedidoDeNota = {
    comprobanteId: 'v-816',
    CodigoReferenciaSii: 'anula',
    motivo: 'Anulación de la venta',
    formaDevolucion: 'efectivo',
    lineas: lineasDeLaNota(venta(), { 'l-cerveza': 6 }),
  }
  /** Como lo lista el servidor: tasa en número, precio bruto y rebaja siempre presentes. */
  const guardado: BorradorGuardado = {
    id: 'nc-vieja',
    comprobanteId: 'v-816',
    motivo: 'Anulación de la venta',
    formaDevolucion: 'efectivo',
    codRef: 1,
    lineas: [
      {
        productoId: 'p-cerveza',
        descripcion: 'Cerveza lata',
        cantidad: 6,
        precioUnitario: 979,
        precioUnitarioBruto: 1165,
        tasaIva: 19,
        descuento: 990,
      },
    ],
  }

  it('lo mismo que se pidió antes: se reusa y no se apila otro', () => {
    expect(queHacerConLosBorradores([guardado], todoEnEfectivo)).toEqual({ reusar: 'nc-vieja', descartar: [] })
  })

  it('si ahora devuelve menos, no sale el viejo por el total', () => {
    const parcial: PedidoDeNota = {
      ...todoEnEfectivo,
      CodigoReferenciaSii: 'corrige_montos',
      motivo: 'Devolución parcial',
      lineas: lineasDeLaNota(venta(), { 'l-cerveza': 2 }),
    }
    expect(queHacerConLosBorradores([guardado], parcial)).toEqual({ reusar: null, descartar: ['nc-vieja'] })
  })

  it('si ahora pide dejarlo a favor, no sale el viejo en efectivo', () => {
    const aFavor: PedidoDeNota = { ...todoEnEfectivo, formaDevolucion: 'a_favor' }
    expect(queHacerConLosBorradores([guardado], aFavor).reusar).toBeNull()
  })

  it('un borrador de un servidor que no dice cómo se devuelve no se da por igual', () => {
    const sinDatos: BorradorGuardado = { ...guardado, formaDevolucion: undefined, codRef: undefined }
    expect(queHacerConLosBorradores([sinDatos], todoEnEfectivo)).toEqual({ reusar: null, descartar: ['nc-vieja'] })
  })

  it('los borradores de otra venta no se tocan', () => {
    const otra: BorradorGuardado = { ...guardado, id: 'nc-otra', comprobanteId: 'v-900' }
    expect(queHacerConLosBorradores([otra], todoEnEfectivo)).toEqual({ reusar: null, descartar: [] })
  })

  it('el que esta ventana acaba de crear se reconoce aunque la lista no lo traiga aún', () => {
    const recien = borradorDelPedido('nc-recien', todoEnEfectivo)
    expect(queHacerConLosBorradores([recien, recien], todoEnEfectivo)).toEqual({ reusar: 'nc-recien', descartar: [] })
  })
})
