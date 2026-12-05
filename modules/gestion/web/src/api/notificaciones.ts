import { http } from './client'
import { RespuestaConError } from './errores'
import { AVISOS_POR_VEZ, comoPagina, type PaginaDeAvisos } from '../lib/campana-con-tope'

/**
 * LOS AVISOS INTERNOS DEL SISTEMA.
 *
 * Existían en el backend desde siempre y no había dónde verlos: el sistema
 * generaba avisos que no leía nadie. Van en una campana en la cabecera y no en
 * una pantalla propia, porque un aviso se mira de paso, mientras se hace otra
 * cosa, y mandarlo a una pantalla aparte es garantizar que no se mire.
 */
export interface Notificacion {
  id: string
  tipo: string
  titulo: string
  mensaje: string
  /** `true` si es del negocio entero y no de una persona. */
  esParaTodoElTenant: boolean
  /**
   * El local del aviso (caja sin cerrar, stock bajo); `null` o ausente = de
   * todo el negocio. Opcional: el servidor de antes no lo manda.
   */
  sucursalId?: string | null
  occurredOn: string
}

export const notificacionesApi = {
  /** Las no leídas de esta persona, más las del negocio. */
  noLeidas: (usuarioId: string) =>
    http.get<Notificacion[]>(`/notificaciones?usuarioId=${encodeURIComponent(usuarioId)}`),
  /**
   * Las más nuevas, hasta `limite`, y cuántas hay sin leer en total (#146).
   * Un servidor de antes no tiene la página (404): ahí se piden como siempre.
   */
  pagina: async (usuarioId: string, limite: number = AVISOS_POR_VEZ): Promise<PaginaDeAvisos> => {
    try {
      return comoPagina(await http.get<PaginaDeAvisos>(`/notificaciones/pagina?limite=${limite}`))
    } catch (e) {
      if (e instanceof RespuestaConError && e.status === 404) {
        return comoPagina(await notificacionesApi.noLeidas(usuarioId))
      }
      throw e
    }
  },
  /** Leído solo para esta persona: a los demás les sigue apareciendo. */
  marcarLeida: (id: string) => http.post(`/notificaciones/${id}/leer`),
  marcarTodasLeidas: (usuarioId: string) => http.post('/notificaciones/leer-todas', { usuarioId }),
}
