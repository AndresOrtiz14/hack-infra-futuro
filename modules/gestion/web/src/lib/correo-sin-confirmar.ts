import { mensajeDeRespuesta, textoDelServidor } from '../api/errores'
import type { Me } from '../api/types'
import type { EstadoDelCorreo } from './hay-correo'

/**
 * SI HAY QUE PEDIRLE A ESTA PERSONA QUE CONFIRME SU CORREO.
 *
 * Solo cuando el backend dice las dos cosas: que tiene correo y que NO está
 * confirmado. Si los campos no vienen (un backend anterior al PRD del
 * onboarding, O1-RF3), no se muestra nada: pedir que confirme a alguien que
 * quizás ya confirmó es peor que no pedirlo.
 *
 * Confirmarlo no habilita nada del sistema. Lo que habilita es recuperar la
 * clave sin depender de nadie, y por eso el aviso existe: el dueño que se
 * olvida de la clave a la semana, con el correo sin confirmar, no tiene salida.
 */
export function hayQueConfirmarElCorreo(usuario: Pick<Me, 'correo' | 'correoConfirmado'> | null): boolean {
  if (usuario === null) return false
  const correo = usuario.correo
  return typeof correo === 'string' && correo.trim() !== '' && usuario.correoConfirmado === false
}

/**
 * SI EL AVISO DE ARRIBA DEL RESUMEN SE MUESTRA.
 *
 * Además del usuario, la instalación: si no manda correos (`lib/hay-correo`),
 * "Mandar de nuevo" es prometer un enlace que no va a llegar, y ahí nadie
 * tiene el correo confirmado, así que el aviso les saldría a todos. Mientras
 * todavía se pregunta, tampoco: aparecer y desaparecer medio segundo después
 * se siente como un error.
 */
export function mostrarAvisoDeCorreo(
  usuario: Pick<Me, 'correo' | 'correoConfirmado'> | null,
  hayCorreo: EstadoDelCorreo,
): boolean {
  return hayCorreo === 'si' && hayQueConfirmarElCorreo(usuario)
}

/** Qué pasó al pedir de nuevo el enlace, en palabras del aviso. */
export type ResultadoDelReenvio =
  | { tipo: 'mandado' }
  | { tipo: 'ya-confirmado' }
  | { tipo: 'el-sistema-no-manda-correos' }
  | { tipo: 'no-se-pudo'; mensaje: string }

/**
 * LEE LO QUE CONTESTÓ EL SERVIDOR AL REENVIAR.
 *
 * Por el código y no por el estado: `CORREO_YA_CONFIRMADO` y
 * `CORREO_NO_CONFIGURADO` son los dos 409, y piden cosas distintas. Lo demás
 * (el tope de pedidos, un error del servidor) se dice con las mismas palabras
 * que el resto del sistema.
 */
export function leerRespuestaDelReenvio(status: number, cuerpo: unknown): ResultadoDelReenvio {
  if (status >= 200 && status < 300) return { tipo: 'mandado' }
  const datos = typeof cuerpo === 'object' && cuerpo !== null ? (cuerpo as { code?: unknown; message?: unknown }) : {}
  if (datos.code === 'CORREO_YA_CONFIRMADO') return { tipo: 'ya-confirmado' }
  if (datos.code === 'CORREO_NO_CONFIGURADO') return { tipo: 'el-sistema-no-manda-correos' }
  return { tipo: 'no-se-pudo', mensaje: mensajeDeRespuesta(status, textoDelServidor(cuerpo)) }
}

/** Lo que se le dice a quien pidió el enlace en un sistema que todavía no manda correos. */
export const ESTE_SISTEMA_NO_MANDA_CORREOS =
  'Este sistema todavía no manda correos, así que no hay enlace que esperar. Tu cuenta funciona igual.'

/** Cómo queda el aviso después de pedir el enlace. */
export interface TrasReenviar {
  /** `mandado`: se ve el "Listo". `escondido`: el aviso se va. `quieto`: se puede volver a pedir. */
  estado: 'mandado' | 'escondido' | 'quieto'
  /** Lo que se dice en el aviso de arriba de la pantalla, si hay algo que decir. */
  aviso: string | null
  /** El error que se muestra adentro del aviso, si lo hubo. */
  error: string | null
}

/**
 * QUÉ HACE EL AVISO CON LA RESPUESTA.
 *
 * Si el sistema todavía no manda correos, lo dice y se esconde: seguir
 * ofreciendo "Mandar de nuevo" sería prometer un enlace que no va a llegar.
 * Si el correo ya estaba confirmado (lo confirmó desde el teléfono, por
 * ejemplo), lo dice y se esconde también, porque ya no hace falta.
 */
export function trasReenviar(resultado: ResultadoDelReenvio): TrasReenviar {
  switch (resultado.tipo) {
    case 'mandado':
      return { estado: 'mandado', aviso: null, error: null }
    case 'ya-confirmado':
      return { estado: 'escondido', aviso: 'Tu correo ya estaba confirmado.', error: null }
    case 'el-sistema-no-manda-correos':
      return { estado: 'escondido', aviso: ESTE_SISTEMA_NO_MANDA_CORREOS, error: null }
    case 'no-se-pudo':
      return { estado: 'quieto', aviso: null, error: resultado.mensaje }
  }
}
