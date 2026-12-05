import { describe, expect, it } from 'vitest'
import { RespuestaConError, SinConexionError } from '../../api/errores'
import { clp } from '../../lib/format'
import type { Renglon } from './carrito'
import {
  avisoDelRedondeo,
  billetesRapidos,
  cambioTrasUnCorte,
  firmaDeLaVenta,
  guardarIntento,
  intentoParaCobrar,
  intentoTrasElError,
  leerIntento,
  lineasDeLaVenta,
  mensajeDelError,
  totalACobrar,
  ventaDeLaCaja,
  vueltoDe,
} from './cobro'

const queso: Renglon = {
  id: 'queso',
  productoId: 'queso',
  descripcion: 'Queso gauda 500 g',
  categoria: 'Fiambrería',
  precio: 4190,
  tasaIva: '19',
  cantidad: 1,
  descuento: 400,
  unidad: 'un',
}
const six: Renglon = {
  id: 'cerveza-six-1',
  productoId: 'cerveza',
  descripcion: 'Cristal lata (Six-pack)',
  categoria: null,
  precio: 999,
  tasaIva: '19',
  cantidad: 6,
  descuento: 0,
  redondeo: 4,
  unidad: 'un',
}

describe('cuánto se cobra y el vuelto', () => {
  it('en efectivo se redondea a $10, el empate a favor del cliente; con tarjeta no', () => {
    expect(totalACobrar(20396, 'efectivo')).toBe(20400)
    expect(totalACobrar(20395, 'efectivo')).toBe(20390)
    expect(totalACobrar(20396, 'debito')).toBe(20396)
    expect(totalACobrar(20396, 'fiado')).toBe(20396)
  })

  it('el aviso del redondeo dice para dónde fue, y no sale si no hay', () => {
    expect(avisoDelRedondeo(20396, clp)).toBe('En efectivo se redondea: $20.396 más $4')
    expect(avisoDelRedondeo(20392, clp)).toBe('En efectivo se redondea: $20.392 menos $2')
    expect(avisoDelRedondeo(20390, clp)).toBeNull()
  })

  it('los billetes rápidos van siempre por encima: $20.400 da $25.000, $30.000 y $50.000', () => {
    expect(billetesRapidos(20400)).toEqual([25000, 30000, 50000])
    expect(billetesRapidos(3200)).toEqual([5000, 10000, 20000])
    expect(billetesRapidos(8000)).toEqual([10000, 20000, 50000])
    expect(billetesRapidos(45000)).toEqual([50000, 100000, 150000])
    expect(billetesRapidos(0)).toEqual([])
  })

  it('el vuelto sale de lo redondeado; si no alcanza, cuánto falta; sin escribir, nada', () => {
    expect(vueltoDe(25000, 20400)).toEqual({ vuelto: 4600 })
    expect(vueltoDe(20000, 20400)).toEqual({ falta: 400 })
    expect(vueltoDe(null, 20400)).toBeNull()
  })
})

describe('la venta que se manda', () => {
  const intento = { clave: 'clave-1', firma: 'f', hechaEn: '2026-10-30T13:05:00.000Z' }

  it('los renglones van con la rebaja a mano y el redondeo dicho aparte, como el borrador', () => {
    expect(lineasDeLaVenta([queso, six])).toEqual([
      { productoId: 'queso', descripcion: 'Queso gauda 500 g', cantidad: 1, precioUnitarioBruto: 4190, tasaIva: '19', descuento: 400, unidadMedida: 'un' },
      {
        productoId: 'cerveza',
        descripcion: 'Cristal lata (Six-pack)',
        cantidad: 6,
        precioUnitarioBruto: 999,
        tasaIva: '19',
        descuento: 4,
        redondeo: 4,
        unidadMedida: 'un',
      },
    ])
  })

  it('EN EFECTIVO: el pago lleva el total exacto y las monedas van en redondeoEfectivo', () => {
    const v = ventaDeLaCaja({
      intento,
      enviadaEn: new Date('2026-10-30T13:06:00.000Z'),
      tipoDocumento: 'boleta',
      clienteId: '',
      cuenta: [queso],
      total: 3790,
      medio: 'efectivo',
    })
    expect(v).toEqual({
      claveIdempotencia: 'clave-1',
      hechaEn: '2026-10-30T13:05:00.000Z',
      enviadaEn: '2026-10-30T13:06:00.000Z',
      tipoDocumento: 'boleta',
      lineas: lineasDeLaVenta([queso]),
      pagos: [{ medioPago: 'efectivo', monto: 3790 }],
    })
    const conMonedas = ventaDeLaCaja({ intento, enviadaEn: new Date(), tipoDocumento: 'boleta', clienteId: '', cuenta: [queso], total: 20396, medio: 'efectivo' })
    expect(conMonedas.pagos).toEqual([{ medioPago: 'efectivo', monto: 20396 }])
    expect(conMonedas.redondeoEfectivo).toBe(4)
  })

  it('con tarjeta no hay redondeo; el fiado va sin pagos y con su cliente', () => {
    const debito = ventaDeLaCaja({ intento, enviadaEn: new Date(), tipoDocumento: 'boleta', clienteId: '', cuenta: [queso], total: 20396, medio: 'debito' })
    expect(debito.pagos).toEqual([{ medioPago: 'debito', monto: 20396 }])
    expect(debito.redondeoEfectivo).toBeUndefined()
    const fiado = ventaDeLaCaja({ intento, enviadaEn: new Date(), tipoDocumento: 'boleta', clienteId: 'maria', cuenta: [queso], total: 3790, medio: 'fiado' })
    expect(fiado.pagos).toEqual([])
    expect(fiado.clienteId).toBe('maria')
  })

  it('la autorización del descuento viaja si hay', () => {
    const v = ventaDeLaCaja({ intento, enviadaEn: new Date(), tipoDocumento: 'factura', clienteId: 'x', cuenta: [queso], total: 3790, medio: 'credito', autorizacionDescuentoId: 'aut-1' })
    expect(v.autorizacionDescuentoId).toBe('aut-1')
  })
})

describe('la clave de la venta', () => {
  const lineas = lineasDeLaVenta([queso])
  const firma = firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: '', fiado: false, lineas })
  let n = 0
  const nueva = () => `clave-${(n += 1)}`

  it('LA MISMA VENTA REPITE SU CLAVE Y SU HORA en cada reintento', () => {
    const primero = intentoParaCobrar(null, firma, new Date('2026-10-30T13:05:00Z'), nueva)
    const reintento = intentoParaCobrar(primero, firma, new Date('2026-10-30T13:09:00Z'), nueva)
    expect(reintento).toBe(primero)
    expect(reintento.hechaEn).toBe('2026-10-30T13:05:00.000Z')
  })

  it('si cambió la cuenta es otra venta: clave nueva', () => {
    const primero = intentoParaCobrar(null, firma, new Date(), nueva)
    const otraFirma = firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: '', fiado: false, lineas: lineasDeLaVenta([queso, six]) })
    expect(intentoParaCobrar(primero, otraFirma, new Date(), nueva).clave).not.toBe(primero.clave)
  })

  it('el medio de pago NO cambia la venta: pasar de efectivo a débito tras un corte encuentra la misma', () => {
    // La firma no lo lleva a propósito; ver `firmaDeLaVenta`.
    expect(firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: '', fiado: false, lineas })).toBe(firma)
    expect(firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: '', fiado: true, lineas })).not.toBe(firma)
  })

  it('un rechazo del servidor olvida el intento; un corte lo conserva', () => {
    expect(intentoTrasElError(new RespuestaConError('La caja está cerrada', 409, null))).toBe('olvidar')
    expect(intentoTrasElError(new SinConexionError())).toBe('conservar')
    expect(intentoTrasElError(new Error('500'))).toBe('conservar')
  })

  it('sin internet se dice claro; si no, el mensaje del servidor', () => {
    expect(mensajeDelError(null, false)).toMatch(/^Se cortó internet y no se supo si la venta llegó/)
    expect(mensajeDelError(new RespuestaConError('A María se le fía hasta $50.000', 409, null), true)).toBe('A María se le fía hasta $50.000')
  })

  it('el intento sobrevive a un F5, y solo en su negocio', () => {
    const datos = new Map<string, string>()
    const a = { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v), removeItem: (k: string) => void datos.delete(k) }
    const intento = { clave: 'c', firma: 'f', hechaEn: '2026-10-30T13:05:00.000Z' }
    guardarIntento('aromos', intento, a)
    expect(leerIntento('aromos', a)).toEqual(intento)
    expect(leerIntento('otro', a)).toBeNull()
    guardarIntento('aromos', null, a)
    expect(leerIntento('aromos', a)).toBeNull()
  })
})

describe('después de un corte, la misma cuenta se cobra como se mandó (A13)', () => {
  const lineas = lineasDeLaVenta([queso])
  const fiadoAMaria = firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: 'maria', fiado: true, lineas })
  const enEfectivo = firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: 'maria', fiado: false, lineas })
  const cortado = { clave: 'clave-1', firma: fiadoAMaria, hechaEn: '2026-11-28T13:05:00.000Z', seMando: true }

  it('el fiado que se cortó no se puede pasar a efectivo: sería otra clave y otra venta', () => {
    // Sin esto, la firma nueva daba una clave nueva y el servidor hacía una segunda venta.
    expect(intentoParaCobrar(cortado, enEfectivo, new Date(), () => 'clave-2').clave).toBe('clave-2')
    expect(cambioTrasUnCorte(cortado, enEfectivo)).toBe(
      'Esta venta ya se mandó al fiado, con boleta, y se cortó antes de saber si llegó. Para no hacerla dos veces, cóbrala otra vez al fiado, con boleta: si había llegado, el sistema la reconoce.',
    )
  })

  it('la factura que se cortó tampoco se puede pasar a boleta, ni a otro cliente', () => {
    const factura = firmaDeLaVenta({ tipoDocumento: 'factura', clienteId: 'ferreteria', fiado: false, lineas })
    const facturaCortada = { ...cortado, firma: factura }
    expect(cambioTrasUnCorte(facturaCortada, firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: 'ferreteria', fiado: false, lineas }))).toMatch(
      /^Esta venta ya se mandó con factura, y se cortó/,
    )
    expect(cambioTrasUnCorte(facturaCortada, firmaDeLaVenta({ tipoDocumento: 'factura', clienteId: 'otro', fiado: false, lineas }))).toMatch(
      /cóbrala otra vez con factura y al mismo cliente:/,
    )
  })

  it('cobrarla igual que se mandó sí se puede: es el reintento con la misma clave', () => {
    expect(cambioTrasUnCorte(cortado, fiadoAMaria)).toBeNull()
  })

  it('si el intento nunca salió (sin internet desde antes), cambiar de medio no duplica nada', () => {
    expect(cambioTrasUnCorte({ ...cortado, seMando: undefined }, enEfectivo)).toBeNull()
    expect(cambioTrasUnCorte(null, enEfectivo)).toBeNull()
  })

  it('otra cuenta es otra venta: el siguiente cliente se cobra como siempre', () => {
    const otraCuenta = firmaDeLaVenta({ tipoDocumento: 'boleta', clienteId: '', fiado: false, lineas: lineasDeLaVenta([six]) })
    expect(cambioTrasUnCorte(cortado, otraCuenta)).toBeNull()
  })
})
