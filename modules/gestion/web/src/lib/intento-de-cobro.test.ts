import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { conDetalle } from '../api/error-con-detalle'
import { ErrorDelSistemaError, RespuestaConError, SinConexionError, TiempoAgotadoError } from '../api/errores'
import { esRechazoDelServidor, firmaDelCobro, intentoParaCobrar, intentoTrasCambiarLaCuenta, type LoQueSeCobra } from './intento-de-cobro'

const leche: LoQueSeCobra = {
  tipoDocumento: 'boleta',
  clienteId: 'consumidor-final',
  formaPago: 'contado',
  lineas: [{ productoId: 'leche', descripcion: 'Leche', cantidad: 1, precioUnitarioBruto: 1150, tasaIva: '19', descuento: 0, unidadMedida: 'un' }],
}

let n = 0
const nueva = () => `clave-${++n}`

describe('la clave del intento de cobro', () => {
  it('EL MISMO COBRO TRAS UN CORTE usa la misma clave: el servidor devuelve la venta que ya creó', () => {
    const primero = intentoParaCobrar(null, firmaDelCobro(leche), nueva, 1000)
    const reintento = intentoParaCobrar(primero, firmaDelCobro(leche), nueva, 5000)
    expect(reintento.clave).toBe(primero.clave)
  })

  it('SI LA CUENTA CAMBIÓ es un intento nuevo: al SII no puede ir la venta vieja con el papel de la nueva', () => {
    const primero = intentoParaCobrar(null, firmaDelCobro(leche), nueva, 1000)
    const aceite = { ...leche, lineas: [{ ...leche.lineas[0], productoId: 'aceite', descripcion: 'Aceite', precioUnitarioBruto: 2890 }] }
    expect(intentoParaCobrar(primero, firmaDelCobro(aceite), nueva, 2000).clave).not.toBe(primero.clave)
    const dosLeches = { ...leche, lineas: [{ ...leche.lineas[0], cantidad: 2 }] }
    expect(intentoParaCobrar(primero, firmaDelCobro(dosLeches), nueva, 2000).clave).not.toBe(primero.clave)
    expect(intentoParaCobrar(primero, firmaDelCobro({ ...leche, tipoDocumento: 'factura' }), nueva, 2000).clave).not.toBe(primero.clave)
    expect(intentoParaCobrar(primero, firmaDelCobro({ ...leche, formaPago: 'credito' }), nueva, 2000).clave).not.toBe(primero.clave)
  })

  it('VACIAR LA CUENTA CIERRA EL INTENTO: el cliente siguiente que compre lo mismo no se lleva la boleta del anterior', () => {
    const primero = intentoParaCobrar(null, firmaDelCobro(leche), nueva, 1000)
    // Tras un corte, la misma cuenta lo reusa: eso es lo que evita la boleta doble.
    expect(intentoParaCobrar(primero, firmaDelCobro(leche), nueva, 2000).clave).toBe(primero.clave)
    // Pero si el cajero vació la cuenta en vez de reintentar, se abandonó el cobro.
    const trasVaciar = intentoTrasCambiarLaCuenta(primero, 0)
    expect(trasVaciar).toBeNull()
    expect(intentoParaCobrar(trasVaciar, firmaDelCobro(leche), nueva, 3000).clave).not.toBe(primero.clave)
  })

  it('sacar un renglón de una cuenta de tres no lo cierra: ese cambio ya lo distingue la firma', () => {
    const primero = intentoParaCobrar(null, firmaDelCobro(leche), nueva, 1000)
    expect(intentoTrasCambiarLaCuenta(primero, 2)).toBe(primero)
  })

  it('un intento de ayer no se reusa', () => {
    const primero = intentoParaCobrar(null, firmaDelCobro(leche), nueva, 0)
    expect(intentoParaCobrar(primero, firmaDelCobro(leche), nueva, 13 * 60 * 60 * 1000).clave).not.toBe(primero.clave)
  })
})

describe('qué error descarta la clave', () => {
  it('UN RECHAZO DEL SERVIDOR (4xx con su código) la descarta: el cobro siguiente no repite el error', () => {
    const tope = conDetalle(new RespuestaConError('Supera el tope de fiado', 409, { code: 'TOPE_DE_FIADO_SUPERADO' }), 409, 'TOPE_DE_FIADO_SUPERADO')
    expect(esRechazoDelServidor(tope)).toBe(true)
    expect(esRechazoDelServidor(conDetalle(new Error('datos'), 422, 'RECEPTOR_INVALIDO'))).toBe(true)
  })

  it('SIN RESPUESTA O CON UN 5xx la conserva: no se sabe si el servidor lo hizo', () => {
    expect(esRechazoDelServidor(new SinConexionError())).toBe(false)
    expect(esRechazoDelServidor(new TiempoAgotadoError())).toBe(false)
    expect(esRechazoDelServidor(conDetalle(new ErrorDelSistemaError(502), 502, null))).toBe(false)
    expect(esRechazoDelServidor(conDetalle(new Error('espera'), 429, null))).toBe(false)
    expect(esRechazoDelServidor(conDetalle(new Error('espera'), 408, null))).toBe(false)
  })
})

describe('el intento guardado', () => {
  beforeEach(() => {
    const almacen = new Map<string, string>([['gestio.tenant', 'negocio-1']])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.resetModules()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('SOBREVIVE A SALIR DE VENDER Y VOLVER: el mismo cobro no sale como segunda boleta', async () => {
    const { guardarIntento, leerIntento, olvidarIntento } = await import('./intento-de-cobro')
    guardarIntento({ clave: 'k1', firma: 'f', guardadoEn: 1 })
    vi.resetModules()
    const otraVez = await import('./intento-de-cobro')
    expect(otraVez.leerIntento()).toEqual({ clave: 'k1', firma: 'f', guardadoEn: 1 })
    olvidarIntento()
    expect(leerIntento()).toBeNull()
  })
})
