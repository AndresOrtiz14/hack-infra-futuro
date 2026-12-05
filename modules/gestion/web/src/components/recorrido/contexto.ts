import { createContext, useContext } from 'react'
import type { LeccionEnVideo } from '../../lib/lecciones'
import type { EstadoDelRecorrido, ParteVisible } from '../../lib/recorrido'

/**
 * LO QUE EL RECORRIDO LES OFRECE A LAS PANTALLAS: la entrada del menú, la línea
 * de Vender y cualquiera que quiera empezarlo o saber si está andando.
 *
 * Vive en su propio archivo, sin componentes, para que el recargado en caliente
 * siga funcionando en el que dibuja el proveedor.
 */
export interface ApiDelRecorrido {
  /** Las partes de ESTA persona, ya filtradas por lo que puede ver. */
  partes: ParteVisible[]
  estado: EstadoDelRecorrido
  /** El velo está puesto. */
  activo: boolean
  /** Lo que dura el recorrido entero de esta persona. */
  minutos: number
  /** Se le puede ofrecer en Vender con la línea de arriba del buscador. */
  ofrecerEnElMostrador: boolean
  /** Desde el principio. */
  empezar: () => void
  /** Donde quedó. */
  seguir: () => void
  siguiente: () => void
  atras: () => void
  /** No lo quiere ahora: queda en el menú y no se vuelve a ofrecer. */
  saltar: () => void
  /** Lo deja en pausa: el menú lo retoma donde quedó. */
  cerrar: () => void
  /** "Ahora no" en la bienvenida o en la línea de Vender. */
  ahoraNo: () => void
  /** Abre la ventana de los dos caminos: en su pantalla o mirando videos. */
  elegir: () => void
  /** Las lecciones en video de esta persona (las mismas partes del recorrido). */
  lecciones: LeccionEnVideo[]
  /** Abre el reproductor en la primera lección que no vio. */
  verLecciones: () => void
}

export const RecorridoContext = createContext<ApiDelRecorrido | null>(null)

/** `null` fuera del proveedor: quien lo usa no dibuja nada. */
export function useRecorrido(): ApiDelRecorrido | null {
  return useContext(RecorridoContext)
}
