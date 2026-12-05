import { RUBROS, type PreguntaDelAlta, type PreguntasDelAlta, type TipoDeNegocioDelAlta } from '../api/config'
import { rubroDeHoy } from './claves-de-modulo'
import { CORREO_DE_SOPORTE } from './soporte'

/**
 * LAS PREGUNTAS DEL ALTA, DEL LADO DEL NAVEGADOR (24-10-2026).
 *
 * Al registrarse ya no se elige solo el rubro: se elige el tipo de negocio y
 * después se contestan preguntas cortas, una por pantalla, con Sí o No. El
 * tipo de negocio deja marcadas las respuestas más comunes, y cada respuesta
 * enciende o apaga módulos. Todo se cambia después en Configuración.
 *
 * Qué se pregunta y qué enciende cada respuesta lo dice el servidor
 * (`GET /tenants/preguntas-del-alta`), que es el que después las enciende: así
 * lo que esta pantalla dice que queda encendido es lo que queda. Acá vive solo
 * el recorrido: qué pantalla sigue, qué se manda y qué se le dice antes de
 * crear el negocio.
 */

export type Respuestas = Record<string, boolean>

/** Cómo va a cargar sus productos. "Ya cargados" no se ofrece todavía: no hay de dónde sacarlos. */
export type CargaDeProductos = 'yo' | 'excel'

/**
 * Los pasos del recorrido, después de los datos de la cuenta: el tipo de
 * negocio, cada pregunta (`p:<clave>`), cómo va a cargar sus productos y el
 * resumen.
 */
export type PasoDelAlta = 'tipo' | `p:${string}` | 'productos' | 'resumen'

/**
 * LOS TIPOS DE NEGOCIO, aunque el servidor no haya contestado: los cuatro
 * rubros y "Otro", que se guarda como almacén. Sin las preguntas, igual se
 * puede elegir el tipo y crear el negocio, como antes.
 */
export function tiposDelAlta(datos: PreguntasDelAlta | null): TipoDeNegocioDelAlta[] {
  if (datos !== null && datos.tipos.length > 0) return datos.tipos
  return [
    ...RUBROS.map((r) => ({ codigo: r.codigo, nombre: r.nombre, rubro: r.codigo, marcadas: {}, noSePregunta: [] })),
    { codigo: 'otro', nombre: 'Otro', rubro: 'almacen', marcadas: {}, noSePregunta: [] },
  ]
}

/** El tipo que llega por la dirección (`?rubro=` desde la vitrina), si existe. */
export function tipoPedido(valor: string | null, tipos: TipoDeNegocioDelAlta[]): string | null {
  if (valor === null) return null
  const deHoy = rubroDeHoy(valor)
  return tipos.some((t) => t.codigo === deHoy) ? deHoy : null
}

/** Lo que el tipo deja marcado, para partir. */
export function respuestasMarcadas(tipo: TipoDeNegocioDelAlta | undefined): Respuestas {
  return { ...(tipo?.marcadas ?? {}) }
}

/**
 * SI ESTA PREGUNTA SE LE HACE EN EL RECORRIDO. No se le hace lo que su tipo de
 * negocio casi nunca hace (queda en No y lo enciende después si quiere, o en
 * "Ver todas las preguntas"), ni la que depende de otra a la que dijo que No.
 */
export function seLePregunta(
  pregunta: PreguntaDelAlta,
  tipo: TipoDeNegocioDelAlta | undefined,
  respuestas: Respuestas,
): boolean {
  if (tipo?.noSePregunta.includes(pregunta.clave)) return false
  return depende(pregunta, respuestas)
}

/** `false` si depende de otra pregunta y a esa le dijo que No. */
export function depende(pregunta: PreguntaDelAlta, respuestas: Respuestas): boolean {
  return pregunta.soloSi === null || respuestas[pregunta.soloSi] === true
}

/**
 * La pregunta de los locales. Ya no pide sus nombres: el plan trae 1 local
 * (08-11-2026) y abrir un segundo chocaría con el tope, así que el resumen le
 * dice cómo sumar los demás.
 */
export const PREGUNTA_DE_LOCALES = 'variosLocales'

/** Lo que se le dice en el resumen al que contestó que tiene más de un local. */
export const PARTES_CON_UN_LOCAL = `Partes con 1 local. Si necesitas más, escríbenos a ${CORREO_DE_SOPORTE}.`

/** Los pasos que le tocan, en orden. Cambian con lo que contesta. */
export function pasosDelAlta(
  datos: PreguntasDelAlta | null,
  tipo: TipoDeNegocioDelAlta | undefined,
  respuestas: Respuestas,
): PasoDelAlta[] {
  const pasos: PasoDelAlta[] = ['tipo']
  for (const pregunta of datos?.preguntas ?? []) {
    if (seLePregunta(pregunta, tipo, respuestas)) pasos.push(`p:${pregunta.clave}`)
  }
  pasos.push('productos', 'resumen')
  return pasos
}

export function pasoSiguiente(pasos: PasoDelAlta[], actual: PasoDelAlta): PasoDelAlta {
  const i = pasos.indexOf(actual)
  return pasos[Math.min(i + 1, pasos.length - 1)] ?? 'resumen'
}

/** `null` = antes del primero, o sea, volver a los datos de la cuenta. */
export function pasoAnterior(pasos: PasoDelAlta[], actual: PasoDelAlta): PasoDelAlta | null {
  const i = pasos.indexOf(actual)
  return i <= 0 ? null : pasos[i - 1]
}

/** "Pregunta 3 de 14": solo cuentan las preguntas, no el tipo ni el resumen. */
export function numeroDePregunta(pasos: PasoDelAlta[], actual: PasoDelAlta): { numero: number; de: number } {
  const preguntas = pasos.filter((p) => p.startsWith('p:'))
  return { numero: preguntas.indexOf(actual) + 1, de: preguntas.length }
}

/**
 * LO QUE VIAJA AL SERVIDOR: Sí o No a TODAS las preguntas, también a las que
 * no se le hicieron (quedan en lo que dejó el tipo, o en No). La que depende
 * de otra a la que dijo que No, va en No.
 */
export function respuestasParaMandar(
  datos: PreguntasDelAlta,
  tipo: TipoDeNegocioDelAlta | undefined,
  respuestas: Respuestas,
): Respuestas {
  const mandar: Respuestas = {}
  for (const pregunta of datos.preguntas) {
    const valor = respuestas[pregunta.clave] ?? tipo?.marcadas[pregunta.clave] ?? false
    mandar[pregunta.clave] = depende(pregunta, respuestas) ? valor : false
  }
  return mandar
}

export interface ModuloDelResumen {
  clave: string
  nombre: string
  /** Lo que hay que saber, cuando no se enciende al tiro. */
  nota?: string
}

export interface ResumenDelAlta {
  /** Lo que viene siempre. */
  siempre: ModuloDelResumen[]
  /** Lo que encienden sus respuestas (y lo que eso necesita para andar). */
  encendidos: ModuloDelResumen[]
}

/**
 * LO QUE QUEDA ENCENDIDO, dicho antes de crear el negocio. Hace la misma cuenta
 * que el servidor: lo pedido más lo que eso necesita (los Pedidos traen los
 * Clientes).
 */
export function resumenDelAlta(datos: PreguntasDelAlta, respuestas: Respuestas): ResumenDelAlta {
  const nombre = (clave: string) => datos.modulos[clave]?.nombre ?? clave

  const encendidos = new Set<string>()
  const encender = (clave: string) => {
    if (encendidos.has(clave)) return
    encendidos.add(clave)
    datos.modulos[clave]?.requiere.forEach(encender)
  }
  for (const pregunta of datos.preguntas) {
    if (respuestas[pregunta.clave] === true && depende(pregunta, respuestas)) pregunta.modulos.forEach(encender)
  }
  for (const clave of datos.siempre) encendidos.delete(clave)

  return {
    siempre: datos.siempre.map((clave) => ({ clave, nombre: nombre(clave) })),
    encendidos: [...encendidos].map((clave) => ({
      clave,
      nombre: nombre(clave),
      ...(datos.seEnciendenDespues[clave] ? { nota: datos.seEnciendenDespues[clave] } : {}),
    })),
  }
}

/** Una lista de nombres como se dice: "Stock, Caja y Fiado". */
export function enPalabras(nombres: string[]): string {
  if (nombres.length <= 1) return nombres.join('')
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

/**
 * A DÓNDE ENTRA APENAS SE CREA EL NEGOCIO.
 *
 * El que dijo que emite con HiGestio pasa directo a cargar su certificado y
 * sus folios, en la pestaña SII (decisión del dueño). Si además tiene un
 * Excel, la pestaña se lo recuerda para después. El que tiene un Excel, y no
 * emite, entra a subirlo. Los demás, al Resumen.
 */
export function destinoAlEntrar(emite: boolean, productos: CargaDeProductos): string {
  // Sin `?paso=`: con él, la pestaña baja sola hasta el paso y el aviso de
  // arriba (qué hacer acá y "Lo hago después") queda fuera de la vista.
  if (emite) return `/configuracion?alta=${productos === 'excel' ? 'excel' : 'si'}#sii`
  if (productos === 'excel') return '/productos?subir=1'
  return '/'
}

/** Cuando sale de la pestaña SII sin terminar: a subir su Excel, o al Resumen. */
export function destinoDespuesDelSii(alta: string | null): string {
  return alta === 'excel' ? '/productos?subir=1' : '/'
}
