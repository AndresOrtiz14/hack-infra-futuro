import { describe, expect, it } from 'vitest'
import {
  alBloquearse,
  avisarBloqueo,
  codigoDeBloqueo,
  NEGOCIO_EN_PAUSA,
  NEGOCIO_SIN_PLAN_VIGENTE,
  NEGOCIO_SUSPENDIDO,
  PlanNoVigenteError,
} from './bloqueo-del-plan'
import { conDetalle, detalleDelError, rutaQueNoExiste } from './error-con-detalle'
import { mensajeDeRespuesta } from './errores'

describe('el 402 del plan', () => {
  it('LA PAUSA (02-11-2026) se reconoce aparte: no es modo consulta, sigue vendiendo', () => {
    expect(codigoDeBloqueo(402, NEGOCIO_EN_PAUSA)).toBe(NEGOCIO_EN_PAUSA)
    expect(new PlanNoVigenteError(NEGOCIO_EN_PAUSA).message).toMatch(/puedes vender, emitir y cobrar/)
  })

  it('se reconoce por el status, con el código que mande el backend', () => {
    expect(codigoDeBloqueo(402, NEGOCIO_SIN_PLAN_VIGENTE)).toBe(NEGOCIO_SIN_PLAN_VIGENTE)
    expect(codigoDeBloqueo(402, NEGOCIO_SUSPENDIDO)).toBe(NEGOCIO_SUSPENDIDO)
  })

  it('un 402 sin código conocido se trata como "sin plan vigente", que es lo que hay que resolver igual', () => {
    expect(codigoDeBloqueo(402, null)).toBe(NEGOCIO_SIN_PLAN_VIGENTE)
    expect(codigoDeBloqueo(402, 'OTRO_NOMBRE')).toBe(NEGOCIO_SIN_PLAN_VIGENTE)
  })

  it('otro status no es un bloqueo del plan, aunque traiga el código', () => {
    expect(codigoDeBloqueo(403, NEGOCIO_SUSPENDIDO)).toBeNull()
    expect(codigoDeBloqueo(409, null)).toBeNull()
  })

  it('EN VEZ DEL ERROR GENÉRICO, la pantalla recibe qué pasa y qué hacer', () => {
    const generico = mensajeDeRespuesta(402, undefined)
    const error = new PlanNoVigenteError(NEGOCIO_SIN_PLAN_VIGENTE)
    expect(error.message).not.toBe(generico)
    expect(error.message).toContain('modo consulta')
    expect(error.message).toContain('activar un plan')
    expect(new PlanNoVigenteError(NEGOCIO_SUSPENDIDO).message).toContain('suspendido')
    expect(detalleDelError(error)).toEqual({ status: 402, codigo: NEGOCIO_SIN_PLAN_VIGENTE })
  })

  it('avisa a quien escucha, y deja de avisar al que se fue', () => {
    const recibidos: string[] = []
    const dejar = alBloquearse((codigo) => recibidos.push(codigo))
    avisarBloqueo(NEGOCIO_SUSPENDIDO)
    dejar()
    avisarBloqueo(NEGOCIO_SIN_PLAN_VIGENTE)
    expect(recibidos).toEqual([NEGOCIO_SUSPENDIDO])
  })
})

describe('el detalle de un error del servidor', () => {
  it('conserva el mensaje y agrega status y código', () => {
    const error = conDetalle(new Error('La pasarela está apagada'), 409, 'PASARELA_APAGADA')
    expect(error.message).toBe('La pasarela está apagada')
    expect(detalleDelError(error)).toEqual({ status: 409, codigo: 'PASARELA_APAGADA' })
  })

  it('una ruta que no existe es un 404 sin código; con código es una regla del negocio', () => {
    expect(rutaQueNoExiste(conDetalle(new Error('Cannot POST /x'), 404, null))).toBe(true)
    expect(rutaQueNoExiste(conDetalle(new Error('No hay suscripción'), 404, 'SUSCRIPCION_NO_ENCONTRADA'))).toBe(false)
    expect(rutaQueNoExiste(conDetalle(new Error('Ya está vigente'), 409, 'SUSCRIPCION_YA_VIGENTE'))).toBe(false)
    expect(rutaQueNoExiste(new Error('sin detalle'))).toBe(false)
  })

  it('de cualquier otra cosa no inventa nada', () => {
    expect(detalleDelError(new Error('x'))).toEqual({ status: null, codigo: null })
    expect(detalleDelError('texto')).toEqual({ status: null, codigo: null })
    expect(detalleDelError(null)).toEqual({ status: null, codigo: null })
  })
})
