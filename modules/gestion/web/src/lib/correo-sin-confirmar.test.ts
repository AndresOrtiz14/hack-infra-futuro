import { describe, expect, it } from 'vitest'
import {
  ESTE_SISTEMA_NO_MANDA_CORREOS,
  hayQueConfirmarElCorreo,
  leerRespuestaDelReenvio,
  mostrarAvisoDeCorreo,
  trasReenviar,
} from './correo-sin-confirmar'
import { CORREO_DE_SOPORTE } from './soporte'

/**
 * EL AVISO DE ARRIBA DEL RESUMEN (PRD del onboarding, O1-RF6).
 *
 * Se equivoca de dos maneras, y las dos son malas: no aparecer al dueño que va
 * a quedar afuera de su negocio el día que olvide la clave, o aparecerle a
 * alguien que ya confirmó, que aprende a ignorar los avisos.
 */
describe('a quién se le pide que confirme su correo', () => {
  it('SÍ al que tiene correo y no lo ha confirmado', () => {
    expect(hayQueConfirmarElCorreo({ correo: 'rosa@losaromos.cl', correoConfirmado: false })).toBe(true)
  })

  it('no al que ya lo confirmó', () => {
    expect(hayQueConfirmarElCorreo({ correo: 'rosa@losaromos.cl', correoConfirmado: true })).toBe(false)
  })

  it('no al que no tiene correo: no hay a dónde mandar el enlace', () => {
    expect(hayQueConfirmarElCorreo({ correo: null, correoConfirmado: false })).toBe(false)
    expect(hayQueConfirmarElCorreo({ correo: '', correoConfirmado: false })).toBe(false)
  })

  it('no si el backend todavía no manda los campos: no se adivina', () => {
    expect(hayQueConfirmarElCorreo({})).toBe(false)
    expect(hayQueConfirmarElCorreo({ correo: 'rosa@losaromos.cl' })).toBe(false)
  })

  it('no sin sesión', () => {
    expect(hayQueConfirmarElCorreo(null)).toBe(false)
  })
})

describe('el aviso y la instalación que no manda correos', () => {
  const sinConfirmar = { correo: 'rosa@losaromos.cl', correoConfirmado: false }

  it('con correo andando, sí', () => {
    expect(mostrarAvisoDeCorreo(sinConfirmar, 'si')).toBe(true)
  })

  it('sin correo, NO: "Mandar de nuevo" sería prometer un enlace que no llega', () => {
    expect(mostrarAvisoDeCorreo(sinConfirmar, 'no')).toBe(false)
  })

  it('mientras se pregunta, todavía no: aparecer y desaparecer se ve como un error', () => {
    expect(mostrarAvisoDeCorreo(sinConfirmar, 'preguntando')).toBe(false)
  })
})

/**
 * LO QUE CONTESTA EL SERVIDOR AL PEDIR DE NUEVO EL ENLACE.
 *
 * Los dos 409 piden cosas distintas, así que se leen por el código.
 */
describe('la respuesta al reenviar', () => {
  it('204: se mandó', () => {
    expect(leerRespuestaDelReenvio(204, null)).toEqual({ tipo: 'mandado' })
  })

  it('409 CORREO_NO_CONFIGURADO: este sistema todavía no manda correos', () => {
    const cuerpo = { statusCode: 409, code: 'CORREO_NO_CONFIGURADO', message: 'No hay servicio de correo' }

    expect(leerRespuestaDelReenvio(409, cuerpo)).toEqual({ tipo: 'el-sistema-no-manda-correos' })
  })

  it('409 CORREO_YA_CONFIRMADO: ya no hace falta', () => {
    const cuerpo = { statusCode: 409, code: 'CORREO_YA_CONFIRMADO', message: 'Tu correo ya está confirmado' }

    expect(leerRespuestaDelReenvio(409, cuerpo)).toEqual({ tipo: 'ya-confirmado' })
  })

  it('lo demás se dice como en el resto del sistema', () => {
    expect(leerRespuestaDelReenvio(429, null)).toEqual({
      tipo: 'no-se-pudo',
      mensaje: 'Demasiados intentos seguidos. Espera un minuto y prueba de nuevo.',
    })
    // El tope por usuario con su propio mensaje: ese es el que se lee.
    expect(leerRespuestaDelReenvio(429, { mensaje: 'Ya pediste tres enlaces. Espera 10 minutos.' })).toEqual({
      tipo: 'no-se-pudo',
      mensaje: 'Ya pediste tres enlaces. Espera 10 minutos.',
    })
    const delServidor = leerRespuestaDelReenvio(500, { message: 'Internal server error' })
    expect(delServidor.tipo).toBe('no-se-pudo')
    expect(delServidor.tipo === 'no-se-pudo' && delServidor.mensaje).toContain(CORREO_DE_SOPORTE)
  })
})

describe('el aviso después de reenviar', () => {
  it('SIN CORREO EN EL SISTEMA dice que todavía no los manda, y se esconde', () => {
    const despues = trasReenviar({ tipo: 'el-sistema-no-manda-correos' })

    expect(despues.estado).toBe('escondido')
    expect(despues.aviso).toBe(ESTE_SISTEMA_NO_MANDA_CORREOS)
    expect(despues.aviso).toContain('todavía no manda correos')
    expect(despues.error).toBeNull()
  })

  it('con el correo ya confirmado, lo dice y se esconde', () => {
    expect(trasReenviar({ tipo: 'ya-confirmado' })).toEqual({
      estado: 'escondido',
      aviso: 'Tu correo ya estaba confirmado.',
      error: null,
    })
  })

  it('si se mandó, queda el "Listo" y no se vuelve a ofrecer', () => {
    expect(trasReenviar({ tipo: 'mandado' })).toEqual({ estado: 'mandado', aviso: null, error: null })
  })

  it('si no se pudo, muestra el error y deja volver a pedir', () => {
    expect(trasReenviar({ tipo: 'no-se-pudo', mensaje: 'Demasiados intentos seguidos.' })).toEqual({
      estado: 'quieto',
      aviso: null,
      error: 'Demasiados intentos seguidos.',
    })
  })
})
