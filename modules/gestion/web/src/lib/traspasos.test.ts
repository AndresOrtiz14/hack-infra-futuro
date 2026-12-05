import { describe, expect, it } from 'vitest'
import type { Traspaso } from '../api/traspasos'
import type { LocalActivo } from '../api/sucursales'
import {
  anularPideClave,
  claveParaElContenido,
  faltanteEscrito,
  esPideClave,
  firmaDelArmado,
  lineasRecibidas,
  localesParaTraspasar,
  loQuePuede,
  seOfrecenTraspasos,
} from './traspasos'

const CENTRO = 'c'
const NORTE = 'n'
const local = (sucursalId: string | null, cuantos = 2): LocalActivo => ({
  alcance: sucursalId === null ? 'consolidado' : 'una',
  sucursalId,
  puedeElegir: true,
  disponibles: [CENTRO, NORTE, 'sur'].slice(0, cuantos).map((id) => ({
    id,
    nombre: id,
    codigoSii: null,
    direccion: null,
    esCasaMatriz: id === CENTRO,
    activa: true,
  })),
})

const traspaso = (estado: Traspaso['estado']): Traspaso => ({
  id: 't',
  numero: 3,
  estado,
  origen: { id: CENTRO, nombre: 'Centro', direccion: null },
  destino: { id: NORTE, nombre: 'Norte', direccion: null },
  nota: null,
  creadoEl: '2026-10-19T12:00:00Z',
  creadoPor: null,
  enviadoEl: null,
  enviadoPor: null,
  recibidoEl: null,
  recibidoPor: null,
  anuladoEl: null,
  anuladoPor: null,
  lineas: [
    { numeroLinea: 1, productoId: 'p', codigo: null, descripcion: 'Coca', unidad: 'unidad', enviada: 10, recibida: null, costoUnitario: 900 },
    { numeroLinea: 2, productoId: 'q', codigo: null, descripcion: 'Pan', unidad: 'kg', enviada: 2.5, recibida: null, costoUnitario: null },
  ],
  unidades: 12.5,
  costo: 9000,
})

describe('traspaso entre locales en la pantalla', () => {
  it('con un solo local, o con el módulo apagado, no se ofrece', () => {
    expect(seOfrecenTraspasos(1, ['traspasos'])).toBe(false)
    expect(seOfrecenTraspasos(2, ['inventario'])).toBe(false)
    expect(seOfrecenTraspasos(2, undefined)).toBe(false)
    expect(seOfrecenTraspasos(2, ['traspasos'])).toBe(true)
  })

  it('al cajero se le ofrece y tiene a dónde mandar, aunque su selector tenga solo su local', () => {
    // El cajero de Norte solo tiene Norte en `/sucursales/activa`; el negocio tiene dos.
    const delCajero = { ...local(NORTE, 1), puedeElegir: false }
    const delServidor = [
      { id: CENTRO, nombre: 'Centro', direccion: null },
      { id: NORTE, nombre: 'Norte', direccion: null },
    ]
    const locales = localesParaTraspasar(delServidor, delCajero)
    expect(locales.map((l) => l.id)).toEqual([CENTRO, NORTE])
    expect(seOfrecenTraspasos(locales.length, ['traspasos'])).toBe(true)
    // Con un servidor de antes, lo del selector.
    expect(localesParaTraspasar('no-contesto', local(CENTRO, 2)).map((l) => l.id)).toEqual([CENTRO, NORTE])
  })

  it('envía el del origen, recibe el del destino, y el admin todo', () => {
    expect(loQuePuede(traspaso('borrador'), false, local(CENTRO))).toMatchObject({ enviar: true, anular: true, enviarYRecibir: false })
    expect(loQuePuede(traspaso('borrador'), false, local(NORTE))).toMatchObject({ enviar: false, anular: false })
    expect(loQuePuede(traspaso('enviado'), false, local(NORTE))).toMatchObject({ recibir: true, anular: false })
    expect(loQuePuede(traspaso('enviado'), false, local(CENTRO))).toMatchObject({ recibir: false, anular: true })
    expect(loQuePuede(traspaso('enviado'), true, local(null))).toEqual({ enviar: false, recibir: true, anular: true, enviarYRecibir: false })
    expect(loQuePuede(traspaso('borrador'), true, local(null))).toMatchObject({ enviar: true, enviarYRecibir: true })
    expect(loQuePuede(traspaso('recibido'), true, local(null))).toEqual({ enviar: false, recibir: false, anular: false, enviarYRecibir: false })
  })

  it('al recibir solo viaja lo que llegó distinto; vacío es completo', () => {
    const { lineas } = traspaso('enviado')
    expect(lineasRecibidas(lineas, {})).toEqual({ lineas: [] })
    expect(lineasRecibidas(lineas, { 1: '7', 2: '2,5' })).toEqual({ lineas: [{ numeroLinea: 1, recibida: 7 }] })
    expect(faltanteEscrito(lineas, { 1: '7', 2: '2' })).toBe(3.5)
  })

  it('el punto decimal no se pierde: lo que entrega el campo ("1.5") se lee como al armar el traspaso', () => {
    // Revisión del 28-11 (#105): "1.5" de 20 entraba como 15, y "9.5" de 10
    // rebotaba con "no puede llegar más".
    const { lineas } = traspaso('enviado')
    expect(lineasRecibidas(lineas, { 1: '9.5', 2: '1.5' })).toEqual({
      lineas: [
        { numeroLinea: 1, recibida: 9.5 },
        { numeroLinea: 2, recibida: 1.5 },
      ],
    })
    expect(faltanteEscrito(lineas, { 1: '9.5', 2: '1.5' })).toBe(1.5)
  })

  it('no deja recibir más de lo que se mandó, y lo dice con el nombre', () => {
    const { lineas } = traspaso('enviado')
    const leido = lineasRecibidas(lineas, { 1: '12' })
    expect('error' in leido && leido.error).toMatch(/De Coca se mandaron 10/)
    expect('error' in lineasRecibidas(lineas, { 2: 'mucho' })).toBe(true)
  })
})

describe('la clave del formulario va con lo que se armó', () => {
  const nueva = (() => {
    let n = 0
    return () => `clave-${++n}`
  })()

  it('el reintento con lo mismo, en otro orden, reusa la clave: no arma dos traspasos', () => {
    const claves = new Map<string, string>()
    const a = firmaDelArmado('centro', 'norte', [
      { productoId: 'P1', cantidad: 5 },
      { productoId: 'p2', cantidad: 2 },
    ])
    const b = firmaDelArmado('centro', 'norte', [
      { productoId: 'p2', cantidad: 2 },
      { productoId: 'p1', cantidad: 5 },
    ])
    expect(claveParaElContenido(claves, a, nueva)).toBe(claveParaElContenido(claves, b, nueva))
  })

  it('corregir una cantidad o el destino estrena clave: no vuelve el borrador de antes', () => {
    const claves = new Map<string, string>()
    const antes = claveParaElContenido(claves, firmaDelArmado('centro', 'norte', [{ productoId: 'p1', cantidad: 5 }]), nueva)
    const otraCantidad = claveParaElContenido(
      claves,
      firmaDelArmado('centro', 'norte', [{ productoId: 'p1', cantidad: 3 }]),
      nueva,
    )
    const otroDestino = claveParaElContenido(claves, firmaDelArmado('centro', 'sur', [{ productoId: 'p1', cantidad: 5 }]), nueva)
    expect(new Set([antes, otraCantidad, otroDestino]).size).toBe(3)
  })
})

describe('anular lo que ya salió', () => {
  it('pide la clave de un administrador solo si va en camino', () => {
    expect(anularPideClave({ estado: 'enviado' })).toBe(true)
    expect(anularPideClave({ estado: 'borrador' })).toBe(false)
  })

  it('reconoce la respuesta del servidor cuando lo enviaron mientras se anulaba', () => {
    expect(esPideClave('TRASPASO_ANULAR_PIDE_CLAVE')).toBe(true)
    expect(esPideClave('CLAVE_INCORRECTA')).toBe(false)
    expect(esPideClave(null)).toBe(false)
  })
})
