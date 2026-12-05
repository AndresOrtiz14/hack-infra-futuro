import type { Notificacion } from '../api/notificaciones'

/**
 * LA CAMPANA CON TOPE (29-11-2026, #146 de la lista).
 *
 * La campana bajaba todos los avisos sin leer de una vez, y un negocio con
 * cientos los recibía enteros cada vez que la campana preguntaba. Ahora pide
 * los 50 más nuevos, sabe cuántos hay en total, y pide más de a 50 si la
 * persona quiere verlos, hasta 200: más allá de eso, lo que sirve es marcar
 * como leído lo que ya se vio.
 */
export const AVISOS_POR_VEZ = 50
export const MAXIMO_DE_AVISOS = 200

/** Lo que contesta `GET /notificaciones/pagina`. */
export interface PaginaDeAvisos {
  avisos: Notificacion[]
  /** Cuántos hay sin leer en total, aunque no hayan venido todos. */
  total: number
}

/**
 * Con un servidor de antes (sin la página) llega la lista sola: es todo lo que
 * hay, así que el total es su largo.
 */
export function comoPagina(respuesta: PaginaDeAvisos | Notificacion[]): PaginaDeAvisos {
  return Array.isArray(respuesta) ? { avisos: respuesta, total: respuesta.length } : respuesta
}

/** Cuántos pedir la próxima vez que apriete "Ver más", o `null` si ya no se ofrece. */
export function siguienteTope(tope: number, pagina: PaginaDeAvisos): number | null {
  if (pagina.total <= pagina.avisos.length || tope >= MAXIMO_DE_AVISOS) return null
  return Math.min(tope + AVISOS_POR_VEZ, MAXIMO_DE_AVISOS)
}

/** La línea de abajo de la lista cuando no se ven todos, o `null` si se ven todos. */
export function losQueNoSeVen(pagina: PaginaDeAvisos): string | null {
  const faltan = pagina.total - pagina.avisos.length
  if (faltan <= 0) return null
  return faltan === 1 ? 'Hay 1 aviso más, más antiguo.' : `Hay ${faltan} avisos más, más antiguos.`
}
