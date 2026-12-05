import { describe, expect, it } from 'vitest'
import type { Cliente } from '../../api/clientes'
import { buscarClientes, loQueFaltaParaCobrar } from './clientes'
import {
  clienteDeLaVenta,
  detalleDeLaQueEspera,
  detalleDeLaVenta,
  documentoDeLaVenta,
  estadoDeLaBoleta,
  documentoDeLaQueEspera,
  lasQueEsperan,
  medioDeCadaVenta,
} from './historial'

const venta = { tipoDocumento: 'boleta', correlativo: 40, folio: null, folioAsignado: 3812, estado: 'emitida', estadoSii: 'aceptada', clienteId: 'cf', receptor: null }

describe('el historial de la caja', () => {
  it('el medio de cada venta sale de cruzar los listados por medio; con dos medios, los dos', () => {
    const m = medioDeCadaVenta([
      { medio: 'efectivo', ids: ['a', 'b'] },
      { medio: 'debito', ids: ['b', 'c'] },
      { medio: 'fiado', ids: ['d'] },
    ])
    expect(m.get('a')).toBe('Efectivo')
    expect(m.get('b')).toBe('Efectivo + Débito')
    expect(m.get('c')).toBe('Débito')
    expect(m.get('d')).toBe('Fiado')
    expect(m.get('z')).toBeUndefined()
  })

  it('el documento lleva el folio del papel; sin folio, el correlativo', () => {
    expect(documentoDeLaVenta(venta)).toBe('Boleta 3812')
    expect(documentoDeLaVenta({ ...venta, folioAsignado: null })).toBe('Boleta 40')
    expect(documentoDeLaVenta({ ...venta, tipoDocumento: 'factura', folioAsignado: 412 })).toBe('Factura 412')
    expect(documentoDeLaVenta({ ...venta, tipoDocumento: 'ticket', folioAsignado: null })).toBe('Interno 40')
  })

  it('la columna Boleta: Emitida, Anulada, Rechazada, y lo que pide que alguien haga algo', () => {
    expect(estadoDeLaBoleta(venta)).toEqual({ texto: 'Emitida', tono: 'ok' })
    expect(estadoDeLaBoleta({ ...venta, estadoSii: 'esperando' })).toEqual({ texto: 'Emitida', tono: 'ok' })
    expect(estadoDeLaBoleta({ ...venta, estado: 'anulada' })).toEqual({ texto: 'Anulada', tono: 'error' })
    expect(estadoDeLaBoleta({ ...venta, estado: 'rechazada' })).toEqual({ texto: 'Rechazada', tono: 'error' })
    expect(estadoDeLaBoleta({ ...venta, estadoSii: 'trabada' })).toEqual({ texto: 'Trabada', tono: 'error' })
    expect(estadoDeLaBoleta({ ...venta, estadoSii: 'sin_boleta' }).tono).toBe('alerta')
  })

  it('a nombre de quién: la razón social de la factura, el cliente o el Consumidor final', () => {
    const clientes = new Map([
      ['cf', { nombre: 'Consumidor Final', esConsumidorFinal: true }],
      ['maria', { nombre: 'María Soto', esConsumidorFinal: false }],
    ])
    expect(clienteDeLaVenta(venta, clientes)).toBe('Consumidor final')
    expect(clienteDeLaVenta({ ...venta, clienteId: 'maria' }, clientes)).toBe('María Soto')
    expect(clienteDeLaVenta({ clienteId: 'x', receptor: { razonSocial: 'Ferretería Lo Prado SpA' } }, clientes)).toBe('Ferretería Lo Prado SpA')
  })
})

const cliente = (c: Partial<Cliente>): Cliente => ({
  id: 'maria',
  nombre: 'María Soto',
  rut: '12345678-5',
  esConsumidorFinal: false,
  activo: true,
  direccion: null,
  telefono: '+56 9 1234 5678',
  email: null,
  razonSocial: '',
  giro: null,
  direccionFiscal: null,
  comuna: null,
  ciudad: null,
  notas: '',
  ...c,
})

describe('los clientes del cobro', () => {
  it('se busca por nombre sin tildes, por RUT sin puntos o por teléfono; nunca el Consumidor final', () => {
    const lista = [cliente({}), cliente({ id: 'cf', nombre: 'Consumidor Final', esConsumidorFinal: true })]
    expect(buscarClientes(lista, 'maria').map((c) => c.id)).toEqual(['maria'])
    expect(buscarClientes(lista, '12.345').map((c) => c.id)).toEqual(['maria'])
    expect(buscarClientes(lista, '1234 5678').map((c) => c.id)).toEqual(['maria'])
    expect(buscarClientes(lista, '').map((c) => c.id)).toEqual(['maria'])
  })

  it('el fiado pide a quién, y respeta el tope del dueño', () => {
    const base = { medio: 'fiado' as const, tipoDocumento: 'boleta' as const, deuda: 0, total: 10000 }
    expect(loQueFaltaParaCobrar({ ...base, cliente: null })).toMatch(/elige a quién se le fía/)
    expect(loQueFaltaParaCobrar({ ...base, cliente: cliente({}) })).toBeNull()
    expect(loQueFaltaParaCobrar({ ...base, cliente: cliente({ topeFiado: 50000 }), deuda: 45000 })).toMatch(/pasaría el tope/)
  })

  it('la factura pide un cliente con sus datos tributarios completos', () => {
    const base = { medio: 'efectivo' as const, tipoDocumento: 'factura' as const, deuda: 0, total: 10000 }
    expect(loQueFaltaParaCobrar({ ...base, cliente: null })).toMatch(/a quién va la factura/)
    expect(loQueFaltaParaCobrar({ ...base, cliente: cliente({}) })).toMatch(/falta/)
    const completo = cliente({ razonSocial: 'María Soto EIRL', giro: 'Almacén', direccionFiscal: 'Los Aromos 12', comuna: 'Maipú' })
    expect(loQueFaltaParaCobrar({ ...base, cliente: completo })).toBeNull()
  })
})

describe('lasQueEsperan', () => {
  const v = (medio: string, cliente: string | null, total: number) => ({ vista: { medio, cliente, total } })
  const ventas = [v('efectivo', null, 8930), v('debito', 'María Soto', 12490)]

  it('todas sin filtro; con el medio, las de ese medio', () => {
    expect(lasQueEsperan(ventas, { medio: '', busca: '' })).toHaveLength(2)
    expect(lasQueEsperan(ventas, { medio: 'debito', busca: '' })).toEqual([ventas[1]])
  })

  it('se buscan por el cliente o el monto', () => {
    expect(lasQueEsperan(ventas, { medio: '', busca: 'maría' })).toEqual([ventas[1]])
    expect(lasQueEsperan(ventas, { medio: '', busca: 'consumidor' })).toEqual([ventas[0]])
    expect(lasQueEsperan(ventas, { medio: '', busca: '8.930' })).toEqual([ventas[0]])
  })
})

describe('las que esperan con folio propio (30-10-2026)', () => {
  it('la que salió con folio es "Boleta N"; la del provisorio, "Por emitir"', () => {
    expect(documentoDeLaQueEspera({ folio: 1203 })).toBe('Boleta 1203')
    expect(documentoDeLaQueEspera({ folio: null })).toBe('Por emitir')
    expect(documentoDeLaQueEspera({})).toBe('Por emitir')
  })

  it('se encuentra por el número de su boleta', () => {
    const v = { vista: { medio: 'efectivo', cliente: null, total: 2500, folio: 1203 } }
    expect(lasQueEsperan([v], { medio: '', busca: '1203' })).toHaveLength(1)
    expect(lasQueEsperan([v], { medio: '', busca: '9999' })).toHaveLength(0)
  })
})

describe('el detalle de la compra (15-11-2026)', () => {
  const linea = (o: Partial<{ id: string; descripcion: string; cantidad: number; unidadMedida: string; precioUnitarioBruto: number | null; descuento: number; subtotal: number }>) => ({
    id: 'l1',
    productoId: 'p1',
    descripcion: 'Cerveza lata',
    cantidad: 6,
    unidadMedida: 'un',
    precioUnitario: 979,
    precioUnitarioBruto: 1165,
    tasaIva: 19,
    descuento: 0,
    subtotal: 5874,
    ...o,
  })
  const clientes = new Map([['cf', { nombre: 'Consumidor final', esConsumidorFinal: true }]])

  it('cada renglón es lo cobrado, con la rebaja de la promoción restada; los renglones suman el total', () => {
    const v = {
      ...venta,
      fecha: '2026-11-15T14:32:00.000Z',
      lineas: [linea({ descuento: 990 }), linea({ id: 'l2', descripcion: 'Queso', cantidad: 0.5, unidadMedida: 'kg', precioUnitarioBruto: 9980 })],
      totales: { total: 5000 + 4990 },
    }
    const d = detalleDeLaVenta(v, clientes)
    expect(d.titulo).toBe('Boleta 3812')
    expect(d.cliente).toBe('Consumidor final')
    expect(d.renglones.map((r) => [r.cantidad, r.precioUnitario, r.rebaja, r.total])).toEqual([
      ['6', 1165, 990, 6000],
      ['0,5 kg', 9980, 0, 4990],
    ])
    expect(d.renglones[0].total).toBe(6990 - 990)
  })

  it('el medio sale del detalle, con la tarjeta; mientras llega, del listado; el fiado sin medio dice Fiado', () => {
    const base = { ...venta, fecha: '2026-11-15T14:32:00.000Z', lineas: [], totales: { total: 0 } }
    expect(
      detalleDeLaVenta({ ...base, medioPago: 'debito', tarjeta: { marca: 'Visa', ultimos4: '4242' }, vendedor: 'Ana' }, clientes, 'Efectivo'),
    ).toMatchObject({ medio: 'Débito', tarjeta: 'Visa terminada en 4242', atendio: 'Ana' })
    expect(detalleDeLaVenta(base, clientes, 'Efectivo + Débito').medio).toBe('Efectivo + Débito')
    expect(detalleDeLaVenta({ ...base, formaPago: 'credito' }, clientes).medio).toBe('Fiado')
    expect(detalleDeLaVenta(base, clientes).medio).toBeNull()
    expect(detalleDeLaVenta({ ...base, medioPago: 'cheque' }, clientes).medio).toBe('Cheque')
  })

  it('lo devuelto con nota de crédito se muestra aparte del total', () => {
    const d = detalleDeLaVenta({ ...venta, fecha: '2026-11-15T14:32:00.000Z', lineas: [], totales: { total: 12490 }, acreditado: 2000 }, clientes)
    expect([d.total, d.devuelto]).toEqual([12490, 2000])
  })

  it('la que espera internet: lo guardado al venderla, con el redondeo, lo que entregó y el vuelto', () => {
    const d = detalleDeLaQueEspera({
      clave: 'k1',
      venta: { hechaEn: '2026-11-15T15:00:00.000Z' },
      vista: {
        total: 12495,
        aCobrar: 12490,
        medio: 'efectivo',
        cliente: null,
        paga: 20000,
        folio: null,
        lineas: [
          { descripcion: 'Pan', cantidad: 1.25, unidad: 'kg', precioUnitario: 2000, total: 2500 },
          { descripcion: 'Bebida', cantidad: 3, unidad: 'un', precioUnitario: 3990, total: 9995 },
        ],
      },
    })
    expect(d).toMatchObject({ titulo: 'Venta por emitir', cliente: 'Consumidor final', medio: 'Efectivo', seCobro: 12490, pago: { paga: 20000, vuelto: 7510 } })
    expect(d.renglones.map((r) => [r.cantidad, r.rebaja, r.total])).toEqual([
      ['1,25 kg', 0, 2500],
      ['3', 1975, 9995],
    ])
  })

  it('la que espera con folio propio es su boleta; con débito no hay vuelto', () => {
    const d = detalleDeLaQueEspera({
      clave: 'k2',
      venta: { hechaEn: '2026-11-15T15:00:00.000Z' },
      vista: { total: 2500, aCobrar: 2500, medio: 'debito', cliente: 'María Soto', paga: null, folio: 1203, lineas: [] },
    })
    expect(d).toMatchObject({ titulo: 'Boleta 1203', cliente: 'María Soto', medio: 'Débito', seCobro: null, pago: null })
  })
})
