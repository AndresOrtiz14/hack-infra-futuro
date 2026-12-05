/**
 * LO QUE SE LE DICE A LA PERSONA CUANDO EL SISTEMA NO CONTESTA O CONTESTA MAL.
 *
 * Antes, cuando el wifi del local se cortaba, la pantalla decía "Failed to
 * fetch" (en inglés, y sin decir qué hacer). Y cuando el servidor tenía un
 * problema decía "Error interno del servidor", que para quien atiende el
 * mostrador es lo mismo que nada. Estas dos clases existen para que ese
 * momento tenga palabras que se entiendan y digan qué hacer, y para que las
 * pantallas puedan distinguir "no llegó" de "llegó y contestó que no".
 *
 * CUANDO SE PIDE QUE NOS ESCRIBAN, SE DICE DÓNDE. Antes decían "avísanos" y no
 * había dónde. El texto es plano y no puede llevar un enlace, así que lleva la
 * dirección escrita: el aviso que lo muestra la convierte en enlace
 * (`TextoConCorreo`), y donde no, igual queda a la vista.
 */
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { anotarError } from '../lib/analitica'

/** No se pudo ni preguntar: sin internet, servidor caído, túnel cortado. */
export class SinConexionError extends Error {
  constructor() {
    super('No pudimos conectarnos. Revisa tu conexión y vuelve a intentar.')
    this.name = 'SinConexionError'
  }
}

/**
 * Se preguntó y el servidor no contestó a tiempo. No es un "no": puede que lo
 * haya hecho igual, así que quien reintenta tiene que reintentar lo MISMO (con
 * la misma clave del intento) y no algo nuevo.
 */
export class TiempoAgotadoError extends SinConexionError {
  constructor() {
    super()
    this.message = 'El sistema no contestó a tiempo. Revisa tu conexión y vuelve a intentar.'
    this.name = 'TiempoAgotadoError'
  }
}

/** El servidor contestó que se rompió algo de su lado (5xx). No es culpa de quien usa. */
export class ErrorDelSistemaError extends Error {
  readonly status: number
  constructor(status: number) {
    super(
      `El sistema tuvo un problema de nuestro lado. Prueba de nuevo en un momento; si sigue igual, escríbenos a ${CORREO_DE_SOPORTE}.`,
    )
    this.name = 'ErrorDelSistemaError'
    this.status = status
  }
}

/**
 * El servidor contestó que no (4xx), con el status y el código de la regla que chocó.
 *
 * El mensaje es el mismo de siempre: quien solo muestra `e.message` no nota la
 * diferencia. Lo que se suma es para la pantalla que tiene que DECIDIR según qué
 * regla fue, como el cobro con la máquina: "ya hay un cobro en curso" no se
 * atiende igual que "cancélalo en la máquina". Esa pantalla lee el `code` que
 * manda el backend, que es contrato estable, en vez de adivinar por el texto,
 * que está escrito para personas y cambia cuando se redacta mejor.
 */
export class RespuestaConError extends Error {
  readonly status: number
  /** El `code` del cuerpo (`YA_HAY_UN_COBRO_EN_CURSO`), o null si no vino. */
  readonly codigo: string | null
  /** El cuerpo tal como llegó, para los datos que acompañan a la regla. */
  readonly cuerpo: Record<string, unknown> | null
  constructor(mensaje: string, status: number, cuerpo: Record<string, unknown> | null) {
    super(mensaje)
    this.name = 'RespuestaConError'
    this.status = status
    this.codigo = typeof cuerpo?.code === 'string' ? cuerpo.code : null
    this.cuerpo = cuerpo
  }
}

/**
 * Lo que se dice cuando el servidor pide esperar y no dijo cuánto.
 *
 * Decía "espera un momento", y en el registro del 17-10 eso terminó en otro
 * intento a los diez segundos, y otro: cada uno volvía a chocar con el tope.
 * Los topes sin mensaje propio son por minuto (el de altas, el de las páginas
 * públicas), así que se dice cuánto es: un minuto. Los que duran más, como el
 * de las claves equivocadas, mandan su propio texto y ese gana.
 */
export const DEMASIADOS_INTENTOS = 'Demasiados intentos seguidos. Espera un minuto y prueba de nuevo.'

/**
 * EL SERVIDOR PIDIÓ ESPERAR (429): demasiadas claves equivocadas, demasiadas
 * claves de administrador mal puestas, o demasiados pedidos seguidos a una
 * página pública. No es "no existe" ni "sin conexión", y no cierra la sesión
 * de nadie: hay que esperar. Lleva el mensaje del servidor, que dice cuánto.
 */
export class DemasiadosIntentosError extends Error {
  readonly status = 429
  constructor(mensaje?: string) {
    super(mensaje ?? DEMASIADOS_INTENTOS)
    this.name = 'DemasiadosIntentosError'
  }
}

/** El 429 de un `fetch` pelado, con el mensaje que haya mandado el servidor. */
export async function demasiadosIntentos(res: Response): Promise<DemasiadosIntentosError> {
  const cuerpo: unknown = await res.json().catch(() => null)
  return new DemasiadosIntentosError(textoDelServidor(cuerpo))
}

/**
 * QUÉ SE DICE CUANDO NO SE PUDO ENTRAR (usuario y clave, correo, o Google).
 *
 * - 429: lo que dijo el servidor ("Demasiados intentos fallidos. Espera 15
 *   minutos o usa Olvidé mi clave."), que sabe cuánto falta.
 * - 5xx: que el sistema no está contestando, no que la clave esté mal.
 * - 409: una regla con nombre que la persona tiene que leer tal cual, como
 *   `CORREO_SIN_CONFIRMAR` al entrar con Google (le dice cómo destrabarlo).
 * - Lo demás (401, 403, 400): `siFalla`, la misma frase para todo, a
 *   propósito: decir "ese usuario no existe" o "está desactivado" le contaría a
 *   cualquiera, probando, quién trabaja en cada negocio.
 */
export async function errorAlEntrar(res: Response, siFalla: string): Promise<Error> {
  // Con el status anotado: "no me deja entrar" es de lo que más se mide (ver `lib/analitica`).
  const detalle = { status: res.status }
  if (res.status === 429) return anotarError(await demasiadosIntentos(res), detalle)
  if (res.status >= 500) return anotarError(new SinConexionError(), detalle)
  if (res.status === 409) {
    const cuerpo: unknown = await res.json().catch(() => null)
    return anotarError(new Error(textoDelServidor(cuerpo) ?? siFalla), detalle)
  }
  return anotarError(new Error(siFalla), detalle)
}

/**
 * LAS FRASES QUE NEST PONE SOLAS cuando nadie escribió una: el tope de pedidos
 * ("ThrottlerException: Too Many Requests") y el guardia que dice que no sin
 * explicar ("Forbidden resource"). Están en inglés y no le dicen nada a quien
 * atiende el mostrador, así que se tratan como si no hubiera mensaje.
 */
const FRASES_DE_RELLENO = [/^(ThrottlerException: )?Too Many Requests\.?$/i, /^Forbidden( resource)?\.?$/i, /^Unauthorized\.?$/i]

function esDeRelleno(texto: string): boolean {
  return FRASES_DE_RELLENO.some((frase) => frase.test(texto.trim()))
}

/**
 * EL MENSAJE QUE MANDÓ EL SERVIDOR, sacado del cuerpo de la respuesta.
 *
 * El backend lo manda en `message` (el sobre de siempre) y algunas respuestas
 * nuevas en `mensaje`: se leen los dos. Una lista (los errores de validación)
 * se junta en una frase. Lo que viene vacío o es relleno en inglés no cuenta.
 */
export function textoDelServidor(cuerpo: unknown): string | undefined {
  if (cuerpo === null || typeof cuerpo !== 'object') return undefined
  const { message, mensaje } = cuerpo as { message?: unknown; mensaje?: unknown }
  for (const candidato of [message, mensaje]) {
    const partes = (Array.isArray(candidato) ? candidato : [candidato]).filter(
      (p): p is string => typeof p === 'string' && p.trim() !== '' && !esDeRelleno(p),
    )
    if (partes.length > 0) return partes.join(', ')
  }
  return undefined
}

/**
 * Traduce una respuesta que no fue OK a una frase para la persona. Cuando el
 * servidor mandó un mensaje pensado para ella (los del backend ya vienen en
 * castellano y humano), se usa ese; cuando no, se pone algo que al menos diga
 * qué pasó y qué hacer, sin números sueltos.
 *
 * El 429 también: el servidor sabe por qué frenó (demasiadas claves
 * equivocadas, demasiados pedidos) y cuánto hay que esperar, y eso vale más
 * que la frase genérica. La genérica queda para cuando no dijo nada.
 */
export function mensajeDeRespuesta(status: number, mensaje: string | string[] | undefined): string {
  if (status >= 500) return new ErrorDelSistemaError(status).message
  const delServidor = textoDelServidor({ message: mensaje })
  if (status === 429) return delServidor ?? DEMASIADOS_INTENTOS
  if (delServidor) return delServidor
  if (status === 403) return 'Tu usuario no tiene permiso para hacer esto. Pídele al administrador que te lo habilite.'
  if (status === 404) return 'No encontramos eso que buscabas. Puede que se haya borrado o que la pantalla esté desactualizada.'
  return `No se pudo hacer (error ${status}). Prueba de nuevo; si sigue igual, escríbenos a ${CORREO_DE_SOPORTE}.`
}
