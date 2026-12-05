import type { EstadoTraspaso, LineaDeTraspaso, LocalDelTraspaso, Traspaso } from '../api/traspasos'
import type { LocalActivo } from '../api/sucursales'
import { leerCantidad } from './numero-escrito'

/**
 * EL TRASPASO ENTRE LOCALES, LO QUE LA PANTALLA DECIDE.
 *
 * Vive acá y no adentro de la pantalla para poder probarlo solo: qué palabras
 * lleva cada estado, cuándo aparece el botón, qué puede hacer esta persona con
 * este traspaso y qué se manda al recibir.
 */

/** Cada estado como lo diría el que lo mira. */
export const ESTADO_DEL_TRASPASO: Record<EstadoTraspaso, string> = {
  borrador: 'Sin enviar',
  enviado: 'En camino',
  recibido: 'Recibido',
  recibido_con_diferencias: 'Recibido con diferencias',
  anulado: 'Anulado',
}

/** Si el negocio tiene encendido el traspaso entre locales. */
export function tieneElModulo(modulosDelNegocio: string[] | undefined): boolean {
  return modulosDelNegocio !== undefined && modulosDelNegocio.includes('traspasos')
}

/**
 * SI SE OFRECE "TRASPASOS". Con un solo local abierto no hay a dónde mandar
 * nada: el botón no aparece. Con el módulo apagado tampoco. Mientras la
 * configuración no llega (`undefined`) no se decide, para no hacer parpadear.
 *
 * `localesAbiertos` son TODOS los del negocio (`GET /traspasos/locales`), no
 * los del selector de arriba: quien no es administrador solo tiene el suyo
 * ahí, y con esa lista el negocio parecía de un solo local.
 */
export function seOfrecenTraspasos(localesAbiertos: number, modulosDelNegocio: string[] | undefined): boolean {
  return tieneElModulo(modulosDelNegocio) && localesAbiertos > 1
}

/** El local donde está parada la sesión, o `null` en "Todos los locales". */
function dondeEsta(local: LocalActivo | null): string | null {
  return local?.alcance === 'una' ? local.sucursalId : null
}

export interface LoQuePuede {
  enviar: boolean
  recibir: boolean
  anular: boolean
  /** Solo el administrador: sale y entra completo en un paso. */
  enviarYRecibir: boolean
}

/**
 * QUÉ PUEDE HACER ESTA PERSONA CON ESTE TRASPASO (la misma regla del
 * servidor): envía y anula cualquiera del origen, recibe cualquiera del
 * destino, el administrador todo desde donde esté. El servidor es el que
 * manda; esto es para no ofrecer un botón que va a responder que no.
 */
export function loQuePuede(t: Traspaso, esAdmin: boolean, local: LocalActivo | null): LoQuePuede {
  const aca = dondeEsta(local)
  const delOrigen = esAdmin || aca === t.origen.id
  const delDestino = esAdmin || aca === t.destino.id
  return {
    enviar: t.estado === 'borrador' && delOrigen,
    recibir: t.estado === 'enviado' && delDestino,
    anular: (t.estado === 'borrador' || t.estado === 'enviado') && delOrigen,
    // Solo antes de salir: ya enviado, lo que corresponde es Recibir (que
    // pregunta cuánto llegó). Ofrecer las dos cosas confundía.
    enviarYRecibir: esAdmin && t.estado === 'borrador',
  }
}

/** Una cantidad como se lee en el mostrador: sin decimales de más, con coma. */
export function cantidadLeible(n: number): string {
  return n.toLocaleString('es-CL', { maximumFractionDigits: 3 })
}

/**
 * LO QUE SE MANDA AL RECIBIR: solo las líneas donde llegó distinto de lo que
 * se mandó. Las que no van se dan por llegadas completas, que es lo normal y
 * lo que el servidor asume.
 *
 * Lo escrito llega como texto del campo ("7", "2,5", "1.5", ""). Vacío es
 * "llegó todo". Devuelve el error en palabras si algo no se puede leer o se
 * pasa.
 *
 * SE LEE CON EL MISMO LECTOR QUE AL ARMAR EL TRASPASO (`leerCantidad`,
 * revisión del 28-11-2026). Antes se borraban los puntos: el campo entrega
 * "1.5" cuando se escribe "1,5", y eso llegaba como 15; "9.5" de 10 rebotaba
 * con "no puede llegar más".
 */
export function lineasRecibidas(
  lineas: LineaDeTraspaso[],
  escrito: Record<number, string>,
): { lineas: Array<{ numeroLinea: number; recibida: number }> } | { error: string } {
  const resultado: Array<{ numeroLinea: number; recibida: number }> = []
  for (const linea of lineas) {
    const texto = (escrito[linea.numeroLinea] ?? '').trim()
    if (texto === '') continue
    const n = leerCantidad(texto)
    if (n === null || !Number.isFinite(n) || n < 0) {
      return { error: `En ${linea.descripcion} escribe cuánto llegó, de 0 a ${cantidadLeible(linea.enviada)}.` }
    }
    if (n > linea.enviada) {
      return {
        error: `De ${linea.descripcion} se mandaron ${cantidadLeible(linea.enviada)}: no puede llegar más. Si llegó de más, recíbelo completo y corrige con un conteo.`,
      }
    }
    if (n !== linea.enviada) resultado.push({ numeroLinea: linea.numeroLinea, recibida: n })
  }
  return { lineas: resultado }
}

/** Cuánto falta en total con lo escrito, para avisar antes de recibir. */
export function faltanteEscrito(lineas: LineaDeTraspaso[], escrito: Record<number, string>): number {
  const leido = lineasRecibidas(lineas, escrito)
  if ('error' in leido) return 0
  return leido.lineas.reduce((suma, r) => {
    const linea = lineas.find((l) => l.numeroLinea === r.numeroLinea)
    return suma + (linea ? linea.enviada - r.recibida : 0)
  }, 0)
}

/** "Centro a Norte", con lo que se sepa. */
export function deDondeAdonde(t: Traspaso): string {
  return `${t.origen.nombre ?? 'Otro local'} a ${t.destino.nombre ?? 'otro local'}`
}

/**
 * A QUÉ LOCALES SE PUEDE MANDAR: los que dice el servidor (`GET
 * /traspasos/locales`), que son todos los del negocio. Solo si el servidor es
 * uno de antes y no contesta, los del selector de arriba.
 *
 * NO SE USA EL SELECTOR DE PRIMERA: al cajero el servidor le pone solo su
 * local ahí (no se puede mover de él), y con esa lista el negocio parecía de
 * un solo local, así que no le aparecía Traspasos ni tenía a dónde mandar.
 */
export function localesParaTraspasar(
  delServidor: LocalDelTraspaso[] | 'no-contesto',
  local: LocalActivo | null,
): LocalDelTraspaso[] {
  if (delServidor !== 'no-contesto') return delServidor
  return (local?.disponibles ?? [])
    .filter((s) => s.activa)
    .map((s) => ({ id: s.id, nombre: s.nombre, direccion: s.direccion }))
}

/**
 * LA FIRMA DE LO QUE SE ARMÓ: los dos locales y cada producto con su cantidad,
 * en cualquier orden. La clave del formulario va atada a esta firma
 * (re-auditoría del 19-10): con la misma clave y otro contenido el servidor
 * devolvía el borrador viejo, y se enviaba lo que no era. El servidor de ahora
 * lo rechaza; la pantalla no llega a eso porque estrena clave al cambiar algo.
 */
export function firmaDelArmado(
  origenId: string,
  destinoId: string,
  lineas: ReadonlyArray<{ productoId: string; cantidad: number }>,
): string {
  const renglones = lineas
    .map((l) => `${l.productoId.toLowerCase()}:${Number(l.cantidad)}`)
    .sort()
    .join('|')
  return `${origenId}>${destinoId}#${renglones}`
}

/**
 * La clave del intento para ESTE contenido: el doble toque o el reintento con
 * lo mismo reusa la suya (no arma dos traspasos), y lo corregido estrena una.
 */
export function claveParaElContenido(claves: Map<string, string>, firma: string, nueva: () => string): string {
  const ya = claves.get(firma)
  if (ya !== undefined) return ya
  const clave = nueva()
  claves.set(firma, clave)
  return clave
}

/**
 * ANULAR LO QUE YA SALIÓ PIDE LA CLAVE DE UN ADMINISTRADOR (re-auditoría del
 * 19-10): la mercadería vuelve al stock del origen aunque vaya en la
 * camioneta, y sin control era la forma de hacerla desaparecer. El borrador no
 * movió nada y se anula con la confirmación de siempre.
 */
export function anularPideClave(t: Pick<Traspaso, 'estado'>): boolean {
  return t.estado === 'enviado'
}

/** El servidor contestó que ahora pide la clave: lo enviaron mientras se anulaba el borrador. */
export function esPideClave(codigo: string | null): boolean {
  return codigo === 'TRASPASO_ANULAR_PIDE_CLAVE'
}
