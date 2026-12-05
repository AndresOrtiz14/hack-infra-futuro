import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import {
  intentoDelPagoDeFiado,
  mensajeAlAnularElPago,
  pagoDeFiadoPideClave,
  pagoDeMasDelServidor,
  pagoMayorQueLaDeuda,
  preguntaPorElPagoDeMas,
} from './pago-de-fiado'

/** Auditoría del 03-11, U03: un pago de $5.000 quedó en $217.505.000 sin preguntar. */
describe('el pago de fiado que no calza con la deuda', () => {
  it('el pago de más se pregunta con los tres números', () => {
    const p = pagoMayorQueLaDeuda(217_505_000, 21_750)
    expect(p).toEqual({ monto: 217_505_000, deuda: 21_750, aFavor: 217_483_250 })
    expect(preguntaPorElPagoDeMas(p!)).toBe(
      'Paga $217.505.000 y debía $21.750: le quedan $217.483.250 a favor. ¿Está bien?',
    )
  })

  it('el pago justo o una parte no preguntan nada', () => {
    expect(pagoMayorQueLaDeuda(21_750, 21_750)).toBeNull()
    expect(pagoMayorQueLaDeuda(5_000, 21_750)).toBeNull()
    expect(pagoMayorQueLaDeuda(Number.NaN, 21_750)).toBeNull()
  })

  it('el 409 del servidor trae SUS números, que son los de ahora', () => {
    const err = new RespuestaConError('Paga más de lo que debe', 409, {
      code: 'PAGO_MAYOR_QUE_LA_DEUDA',
      monto: 10_000,
      deuda: 4_000,
      aFavor: 6_000,
    })
    expect(pagoDeMasDelServidor(err)).toEqual({ monto: 10_000, deuda: 4_000, aFavor: 6_000 })
    // Sin `aFavor`, se saca de los otros dos.
    const sinAFavor = new RespuestaConError('x', 409, { code: 'PAGO_MAYOR_QUE_LA_DEUDA', monto: 10_000, deuda: 4_000 })
    expect(pagoDeMasDelServidor(sinAFavor)?.aFavor).toBe(6_000)
  })

  it('otro error, o el 409 sin números, no se toma por la pregunta', () => {
    expect(pagoDeMasDelServidor(new RespuestaConError('x', 409, { code: 'CLAVE_INCORRECTA' }))).toBeNull()
    expect(pagoDeMasDelServidor(new RespuestaConError('x', 409, { code: 'PAGO_MAYOR_QUE_LA_DEUDA' }))).toBeNull()
    expect(pagoDeMasDelServidor(new Error('sin conexión'))).toBeNull()
  })
})

/** Auditoría del 03-11, U04: un pago de fiado mal anotado no se podía deshacer. */
describe('lo que se dice cuando anular un pago no resulta', () => {
  it('con la frase del servidor, esa', () => {
    const err = new RespuestaConError('La clave no es válida', 409, { code: 'CLAVE_INCORRECTA', message: 'La clave no es válida' })
    expect(mensajeAlAnularElPago(err)).toBe('La clave no es válida')
  })

  it('sin frase, una por regla', () => {
    expect(mensajeAlAnularElPago(new RespuestaConError('x', 409, { code: 'CLAVE_INCORRECTA' }))).toContain('administrador')
    expect(mensajeAlAnularElPago(new RespuestaConError('x', 404, { code: 'PAGO_DE_FIADO_NO_ENCONTRADO' }))).toContain(
      'ya no está',
    )
  })

  it('un servidor de antes, sin la ruta, no responde en inglés', () => {
    const err = new RespuestaConError('Cannot POST /api/x', 404, { message: 'Cannot POST /api/x', statusCode: 404 })
    expect(mensajeAlAnularElPago(err)).toBe(
      'Anular un pago todavía no está disponible en tu sistema. Prueba de nuevo más tarde.',
    )
  })
})

/** Auditoría del 12-11, S18: "pagó por transferencia" bajaba la deuda sin clave. */
describe('el pago de fiado que pide la clave de un administrador', () => {
  it('por transferencia o cheque la pide: nadie coteja que el dinero llegó', () => {
    expect(pagoDeFiadoPideClave(true, 'transferencia')).toBe(true)
    expect(pagoDeFiadoPideClave(true, 'cheque')).toBe(true)
  })

  it('en efectivo o con tarjeta no: se cotejan al cerrar la caja y con el depósito', () => {
    expect(pagoDeFiadoPideClave(true, 'efectivo')).toBe(false)
    expect(pagoDeFiadoPideClave(true, 'debito')).toBe(false)
    expect(pagoDeFiadoPideClave(true, 'credito')).toBe(false)
  })

  it('si el dinero no entra a la caja es una rebaja: la pide siempre', () => {
    expect(pagoDeFiadoPideClave(false, 'efectivo')).toBe(true)
  })
})

/**
 * LA CLAVE DEL PAGO DE FIADO CAMBIA AL CORREGIR EL MONTO (#81 de la lista del
 * 29-11-2026): con la clave fija, el reintento con el monto corregido se
 * quedaba con el primero.
 */
describe('intentoDelPagoDeFiado', () => {
  it('el reintento con el mismo monto es el mismo pago: no le baja la deuda dos veces', () => {
    const primero = intentoDelPagoDeFiado(null, 'vecina', 5000)
    expect(intentoDelPagoDeFiado(primero, 'vecina', 5000).clave).toBe(primero.clave)
  })

  it('CORREGIR EL MONTO DESPUÉS DE UN CORTE ES OTRO PAGO, con otra clave', () => {
    const conCincuenta = intentoDelPagoDeFiado(null, 'vecina', 50000)
    expect(intentoDelPagoDeFiado(conCincuenta, 'vecina', 5000).clave).not.toBe(conCincuenta.clave)
  })
})
