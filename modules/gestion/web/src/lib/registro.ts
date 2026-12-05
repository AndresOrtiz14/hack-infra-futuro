import {
  EsperaParaComprobarError,
  RUBROS_QUE_SE_OFRECEN,
  SinConexionError,
  type AltaDeNegocio,
  type DisponibilidadSubdominio,
} from '../api/config'
import { rubroDeHoy } from './claves-de-modulo'
import { TERMINOS_VERSION } from './version-de-los-terminos'

/** Lo que el backend exige, dicho acá para avisar antes de mandar. */
export const LARGO_MINIMO_DE_CLAVE = 8

/** Con qué usuario nace el dueño. El backend usa el mismo por defecto. */
export const USUARIO_DEL_DUENO = 'admin'

/**
 * CON QUÉ PLAN NACE EL NEGOCIO: el único. Ya no se elige (08-11-2026), y un
 * enlace viejo con `?plan=pyme` o `?plan=pro` no se lee: abre el registro igual.
 */
export const PLAN_DEL_ALTA = 'inicio'

/** Lo que la persona llenó en la pantalla de registro. */
export interface FormularioDeAlta {
  nombre: string
  subdominio: string
  /** Qué dijo el servidor de la dirección escrita; `null` mientras no contesta. */
  estadoDireccion: DisponibilidadSubdominio | null
  rubro: string
  email: string
  /** La credencial de Google, si tomó el correo de su cuenta. */
  tokenDeGoogle: string | null
  password: string
  password2: string
  /** Si está mirando la clave: mirándola, no hace falta escribirla dos veces. */
  verClave: boolean
  /** La casilla de los Términos y condiciones y la Política de privacidad. */
  aceptaTerminos: boolean
}

/** Lo primero que le falta al formulario, en el orden en que se llena. */
export type LoQueFalta = 'nombre' | 'direccion' | 'correo' | 'clave' | 'terminos'

export function correoConFormaRara(email: string): boolean {
  return email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function claveConfirmada(f: Pick<FormularioDeAlta, 'password' | 'password2' | 'verClave'>): boolean {
  return f.verClave || (f.password2 !== '' && f.password2 === f.password)
}

/**
 * QUÉ LE FALTA PARA PODER CREAR EL NEGOCIO, o `null` si ya está.
 *
 * La casilla de los términos va última a propósito: es la única que se puede
 * resolver con un toque, así que cuando es lo único que falta la pantalla lo
 * dice con nombre, en vez de dejar el botón apagado sin explicación.
 */
export function loQueFaltaParaCrear(f: FormularioDeAlta): LoQueFalta | null {
  if (f.nombre.trim() === '') return 'nombre'
  if (f.estadoDireccion !== 'libre') return 'direccion'
  if (f.email.trim() === '' || correoConFormaRara(f.email)) return 'correo'
  if (f.password.length < LARGO_MINIMO_DE_CLAVE || !claveConfirmada(f)) return 'clave'
  if (!f.aceptaTerminos) return 'terminos'
  return null
}

/**
 * SI SE PUEDE CREAR EL NEGOCIO. Sin la casilla de los términos, no: es lo que
 * deja constancia de que aceptó, y custodiamos su certificado digital (PRD del
 * onboarding, O9).
 */
export function puedeCrearElNegocio(f: FormularioDeAlta): boolean {
  return loQueFaltaParaCrear(f) === null
}

/**
 * LO QUE VIAJA AL BACKEND AL CREAR EL NEGOCIO.
 *
 * `aceptaTerminos` y `versionTerminos` van siempre juntos: una aceptación sin
 * versión no dice qué se aceptó. Con Google, el correo lo saca el servidor de
 * la credencial y no del tipeado.
 */
export function cuerpoDelAlta(
  f: FormularioDeAlta,
  respuestas?: Record<string, boolean>,
  /** La respuesta de la casilla de Cloudflare, si hay captcha (#141). */
  captcha?: string | null,
): AltaDeNegocio {
  return {
    nombre: f.nombre.trim(),
    subdominio: f.subdominio,
    rubro: f.rubro,
    plan: PLAN_DEL_ALTA,
    email: f.email.trim(),
    ...(f.tokenDeGoogle !== null ? { googleIdToken: f.tokenDeGoogle } : {}),
    admin: { username: USUARIO_DEL_DUENO, password: f.password },
    aceptaTerminos: f.aceptaTerminos,
    versionTerminos: TERMINOS_VERSION,
    // Lo que contestó a las preguntas del alta. Sin ellas (el servidor no las
    // mandó), nace con lo que marca su rubro, como antes.
    ...(respuestas !== undefined ? { respuestas } : {}),
    // Sin captcha no viaja nada: un backend sin clave secreta ni lo mira.
    ...(captcha ? { captcha } : {}),
  }
}

/**
 * EL RUBRO QUE LLEGA POR LA DIRECCIÓN, si es uno de verdad.
 *
 * La vitrina lo manda cuando la persona eligió su rubro allá (`?rubro=`): que
 * tenga que volver a buscarlo en la lista es hacerle repetir una decisión. El
 * parámetro lo escribe cualquiera, así que solo se usa un rubro que hoy se
 * ofrece: un enlace viejo con `?rubro=restaurant` no puede marcar lo que la
 * lista ya no tiene.
 */
export function rubroPedido(valor: string | null): string | null {
  if (valor === null) return null
  // Un enlace guardado de antes del 24-10-2026 (`?rubro=verduleria`) marca el
  // rubro en que se juntó.
  const deHoy = rubroDeHoy(valor)
  return RUBROS_QUE_SE_OFRECEN.some((r) => r.codigo === deHoy) ? deHoy : null
}

/** Cómo terminó el alta, cuando el negocio sí se creó. */
export type ResultadoDelAlta = 'adentro' | 'creado_sin_entrar'

/**
 * CREA EL NEGOCIO Y ENTRA SOLO.
 *
 * Son dos pasos y pueden fallar por separado. Antes, si el alta salía bien y
 * el ingreso automático fallaba (una conexión que se corta, el usuario del
 * dueño que el servidor todavía no terminó de crear), la pantalla mostraba el
 * error igual que un alta fallida: la persona volvía a intentar con la misma
 * dirección y le decían que ya estaba tomada, por ella misma.
 *
 * Si falla crear, se lanza el error: no hay negocio. Si falla entrar, el
 * negocio existe y se dice así.
 */
export async function crearYEntrar(pasos: {
  crear: () => Promise<unknown>
  entrar: () => Promise<unknown>
}): Promise<ResultadoDelAlta> {
  await pasos.crear()
  try {
    await pasos.entrar()
    return 'adentro'
  } catch {
    return 'creado_sin_entrar'
  }
}

/** La dirección por la que se entra al negocio, como se la decimos a la persona. */
export function direccionDelNegocio(subdominio: string): string {
  return `${subdominio}.higestio.com`
}

/**
 * CUÁNTO SE ESPERA A QUE LA PERSONA TERMINE DE ESCRIBIR antes de comprobar la
 * dirección. Con medio segundo, quien escribe despacio hacía una consulta en
 * cada pausa y pasaba el límite del servidor.
 */
export const PAUSA_ANTES_DE_COMPROBAR_MS = 1200

/** Lo que se le dice a la persona y cuándo se vuelve a probar solo. */
export interface ComprobacionFallida {
  mensaje: string
  reintentarEnMs: number
}

/**
 * QUÉ HACER SI NO SE PUDO COMPROBAR LA DIRECCIÓN.
 *
 * POR QUÉ: el error se tragaba en silencio. No aparecía "Está libre" ni ningún
 * aviso, y "Crear mi negocio" quedaba gris para siempre, sin explicación. Ahora
 * se dice qué pasa y se vuelve a comprobar solo, sin que tenga que borrar y
 * reescribir la dirección.
 */
export function siNoSePudoComprobar(error: unknown): ComprobacionFallida {
  if (error instanceof EsperaParaComprobarError) {
    const pedido = Number.isFinite(error.segundos) && error.segundos > 0 ? error.segundos * 1000 : 20_000
    return {
      mensaje: 'Estamos comprobando muchas direcciones seguidas. Espera unos segundos y la comprobamos sola.',
      reintentarEnMs: Math.min(Math.max(pedido, 5_000), 60_000),
    }
  }
  if (error instanceof SinConexionError) {
    return { mensaje: 'No pudimos comprobar la dirección: revisa tu conexión. Volvemos a probar solos.', reintentarEnMs: 15_000 }
  }
  return { mensaje: 'No pudimos comprobar la dirección. Volvemos a probar en unos segundos.', reintentarEnMs: 15_000 }
}
