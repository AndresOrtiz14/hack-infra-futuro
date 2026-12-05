import { RespuestaConError } from '../api/errores'
import type { EnvioEnRevisionResuelto, EnvioSinRespuesta } from '../api/boletas'

/**
 * EL ENVÍO QUE EL SII RECIBIÓ Y NO CONTESTÓ, DICHO PARA EL DUEÑO (F4.4 del 01-12).
 *
 * El SII lo recibió, pero después de unas 48 consultas todavía no dice si lo
 * acepta, y el sistema dejó de preguntar solo. Antes quedaba así para siempre:
 * sus boletas seguían "enviadas" y no había botón para volver a preguntar.
 * Ahora el administrador lo ve en el Resumen con "Volver a consultar".
 *
 * Es distinto del envío "en duda" (`envio-en-duda.ts`): ese salió y no se sabe
 * si llegó; este llegó, y el SII tiene su número de seguimiento.
 */

/** Lo que dice el aviso cuando el sistema quedó en volver a preguntar. */
export const LISTO_SE_VUELVE_A_CONSULTAR = 'Listo: se vuelve a consultar al SII en los próximos minutos.'

/** Lo que dice cuando el envío ya tiene respuesta del SII (otro lo consultó, o el SII contestó). */
export const YA_TIENE_RESPUESTA = 'Ese envío ya tiene respuesta del SII: ya no hace falta volver a consultarlo.'

/** "3 boletas", "1 boleta", "2 documentos": cuántas lleva, como se buscan en el SII. */
export function cuantasLleva(envio: Pick<EnvioSinRespuesta, 'tipoSobre' | 'cantidadDocumentos'>): string {
  const n = envio.cantidadDocumentos
  if (envio.tipoSobre === 'boleta') return n === 1 ? '1 boleta' : `${n} boletas`
  return n === 1 ? '1 documento' : `${n} documentos`
}

/**
 * El texto del error al tocar "Volver a consultar". El 409 es que el envío ya
 * tiene respuesta del SII (otro administrador lo consultó, o el SII contestó
 * entretanto): no es una falla, se dice así y la lista se actualiza. El 404,
 * que el envío ya no está.
 */
export function errorAlReconsultar(error: unknown): string {
  if (error instanceof RespuestaConError) {
    if (error.status === 409 || error.codigo === 'TRANSICION_SOBRE_INVALIDA') return YA_TIENE_RESPUESTA
    if (error.status === 404) return 'Ese envío ya no está en la lista.'
  }
  return error instanceof Error && error.message
    ? error.message
    : 'No se pudo volver a consultar. Inténtalo de nuevo en un rato.'
}

/**
 * Si después del error hay que volver a pedir la lista: con el 409 y el 404 el
 * envío ya no debería estar, y la lista se pone al día.
 */
export function cambioLaLista(error: unknown): boolean {
  return error instanceof RespuestaConError && (error.status === 409 || error.status === 404)
}

/**
 * LO QUE CONTESTÓ EL SII (R1.5 del repaso fiscal). Si el envío trae `glosa`, el
 * SII sí respondió y el envío quedó para revisión: se dice lo que contestó. Sin
 * glosa (null, vacía o un servidor anterior que no la manda), el SII no
 * contestó en 48 horas y todo sigue como antes: null.
 *
 * "Volver a consultar" se ofrece en los dos casos (R2.7 del repaso fiscal): en
 * los envíos en revisión (un VOF, un 106, una respuesta que no se pudo leer)
 * era la única salida, y sacarlo los dejaba sin nada que hacer en la pantalla.
 * Al reabrirlo, el servidor borra esta glosa vieja.
 */
export function loQueContestoElSii(envio: Pick<EnvioSinRespuesta, 'glosa'>): string | null {
  const glosa = envio.glosa?.trim()
  return glosa ? `El SII contestó "${glosa}": revísalo en el sitio del SII.` : null
}

/**
 * "REVISAR CON EL SII" (F5.5 del ciclo fiscal, 03-12-2026). Cuando el SII
 * contestó algo (un 106: el RUT que firma no tiene permiso de envío; un VOF: no
 * encontró el archivo), el envío no se procesó y sus boletas quedaban
 * "enviadas" para siempre. Ahora el administrador revisa en el sitio del SII y
 * dice si llegó: si no, las boletas vuelven a salir con su mismo folio; si sí,
 * se vuelve a consultar.
 *
 * Solo con glosa: sin ella el SII no contestó nada y puede tener el envío, y
 * reenviarlo mandaría los mismos folios dos veces. Ahí queda "Volver a
 * consultar". Tampoco después de un 409: el envío ya no está en revisión.
 */
export function sePuedeRevisarConElSii(envio: Pick<EnvioSinRespuesta, 'glosa'>, yaNoEstaEnRevision = false): boolean {
  return !yaNoEstaEnRevision && loQueContestoElSii(envio) !== null
}

/** "3 boletas", "1 boleta", "2 documentos", para los avisos de la revisión. */
function cuantos(n: number, tipoSobre: EnvioSinRespuesta['tipoSobre']): string {
  return cuantasLleva({ tipoSobre, cantidadDocumentos: n })
}

/** Lo que se dice después de "No llegó" o "Sí llegó". */
export function avisoAlResolver(
  llego: boolean,
  respuesta: Pick<EnvioEnRevisionResuelto, 'documentosALaCola' | 'documentosRechazados'>,
  tipoSobre: EnvioSinRespuesta['tipoSobre'],
): { texto: string; tono: 'ok' | 'error' } {
  if (llego) return { texto: LISTO_SE_VUELVE_A_CONSULTAR, tono: 'ok' }
  const aLaCola = respuesta.documentosALaCola ?? 0
  const rechazados = respuesta.documentosRechazados ?? 0
  const partes: string[] = []
  if (aLaCola > 0) {
    partes.push(
      aLaCola === 1
        ? `${cuantos(1, tipoSobre)} vuelve a salir con su mismo folio en unos minutos.`
        : `Las ${cuantos(aLaCola, tipoSobre)} vuelven a salir con su mismo folio en unos minutos.`,
    )
  }
  if (rechazados > 0) {
    partes.push(
      `${cuantos(rechazados, tipoSobre)} ${rechazados === 1 ? 'quedó rechazada' : 'quedaron rechazadas'}: el SII no ${
        rechazados === 1 ? 'la' : 'las'
      } recibió cuatro veces. ${rechazados === 1 ? 'Reemítela' : 'Reemítelas'}.`,
    )
  }
  if (partes.length === 0) partes.push('Listo: el envío quedó como no recibido.')
  return { texto: partes.join(' '), tono: rechazados > 0 ? 'error' : 'ok' }
}

/**
 * El error al revisar: el 409 (`TRANSICION_SOBRE_INVALIDA`) es que el envío ya
 * no está en revisión; se dice lo que contestó el servidor y queda solo
 * "Volver a consultar". El 404, que ya no está.
 */
export function errorAlResolver(error: unknown): { texto: string; yaNoEstaEnRevision: boolean } {
  if (error instanceof RespuestaConError) {
    if (error.status === 409 || error.codigo === 'TRANSICION_SOBRE_INVALIDA') {
      return { texto: error.message || YA_TIENE_RESPUESTA, yaNoEstaEnRevision: true }
    }
    if (error.status === 404) return { texto: 'Ese envío ya no está en la lista.', yaNoEstaEnRevision: true }
  }
  return {
    texto: error instanceof Error && error.message ? error.message : 'No se pudo revisar el envío. Inténtalo de nuevo en un rato.',
    yaNoEstaEnRevision: false,
  }
}
