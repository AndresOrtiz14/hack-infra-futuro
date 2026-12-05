import { describe, expect, it } from 'vitest'
import { intentoDespuesDelError, intentoPara, intentoDeLaCaja } from './intento-de-guardado'
import { RespuestaConError, SinConexionError } from '../api/errores'

describe('intentoPara', () => {
  const gasto = { monto: 3500, descripcion: 'Bolsas', cuentaId: 'caja' }

  it('el reintento de lo mismo lleva la misma clave: el servidor no lo anota dos veces', () => {
    const primero = intentoPara(null, gasto, 'gasto')
    const reintento = intentoPara(primero, { ...gasto }, 'gasto')
    expect(reintento.clave).toBe(primero.clave)
  })

  it('si la persona corrige algo entre un intento y otro, es otro guardado con otra clave', () => {
    const primero = intentoPara(null, gasto, 'gasto')
    const corregido = intentoPara(primero, { ...gasto, monto: 4000 }, 'gasto')
    expect(corregido.clave).not.toBe(primero.clave)
  })

  it('sin intento previo (el anterior salió bien) la clave es nueva', () => {
    const a = intentoPara(null, gasto, 'gasto')
    const b = intentoPara(null, gasto, 'gasto')
    expect(a.clave).not.toBe(b.clave)
  })
})

describe('intentoDespuesDelError', () => {
  const traslado = { monto: 20000, destino: 'norte' }

  it('si el servidor dijo que no, no hizo nada: el próximo envío lleva clave nueva', () => {
    const primero = intentoPara(null, traslado, 'traslado')
    const despues = intentoDespuesDelError(primero, new RespuestaConError('Clave incorrecta', 403, null))
    expect(despues).toBeNull()
    expect(intentoPara(despues, traslado, 'traslado').clave).not.toBe(primero.clave)
  })

  it('si se cortó la señal, puede haberlo hecho: el reintento lleva la misma clave', () => {
    const primero = intentoPara(null, traslado, 'traslado')
    const despues = intentoDespuesDelError(primero, new SinConexionError())
    expect(intentoPara(despues, traslado, 'traslado').clave).toBe(primero.clave)
  })
})

/**
 * "PONER PLATA" Y "ABRIR LA CAJA" CAMBIAN LA CLAVE CON EL MONTO (#10 de la
 * lista del 29-11-2026). Con la clave fija por ventana, el reintento con el
 * monto corregido se quedaba con el primero.
 */
describe('intentoDeLaCaja', () => {
  it('el reintento con el mismo monto es el mismo intento: el servidor no lo anota dos veces', () => {
    const primero = intentoDeLaCaja(null, 'puse-plata', { cuentaId: 'caja', monto: 5000 })
    expect(intentoDeLaCaja(primero, 'puse-plata', { cuentaId: 'caja', monto: 5000 }).clave).toBe(primero.clave)
  })

  it('CORREGIR EL MONTO DESPUÉS DE UN CORTE ES OTRO INTENTO, con otra clave', () => {
    const conCincuenta = intentoDeLaCaja(null, 'puse-plata', { cuentaId: 'caja', monto: 50000 })
    const corregido = intentoDeLaCaja(conCincuenta, 'puse-plata', { cuentaId: 'caja', monto: 5000 })
    expect(corregido.clave).not.toBe(conCincuenta.clave)

    const abrirCon = intentoDeLaCaja(null, 'apertura', { cuentaId: null, monto: 30000 })
    expect(intentoDeLaCaja(abrirCon, 'apertura', { cuentaId: null, monto: 3000 }).clave).not.toBe(abrirCon.clave)
  })

  it('poner plata y abrir la caja no comparten clave aunque sea el mismo monto', () => {
    const puso = intentoDeLaCaja(null, 'puse-plata', { cuentaId: 'caja', monto: 5000 })
    expect(intentoDeLaCaja(puso, 'apertura', { cuentaId: 'caja', monto: 5000 }).clave).not.toBe(puso.clave)
  })
})
