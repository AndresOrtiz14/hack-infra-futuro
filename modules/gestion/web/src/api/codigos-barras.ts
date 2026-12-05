import { http } from './client'
import { RespuestaConError } from './errores'
import { codigosQueNoExisten } from '../lib/codigos-que-no-existen'

export interface CodigoConocido {
  ean: string
  nombre: string
  marca: string | null
  fuente: 'comunidad' | 'off'
}

/** Los que el servidor dijo que no conoce, por un rato: no se vuelve a preguntar en cada escaneo. */
const losQueNoExisten = codigosQueNoExisten()

export const codigosBarrasApi = {
  /** Lookup del diccionario global; null si nadie lo conoce todavía. */
  consultar: async (ean: string): Promise<CodigoConocido | null> => {
    if (losQueNoExisten.noExiste(ean)) return null
    try {
      return await http.get<CodigoConocido>(`/codigos-barras/${ean}`)
    } catch (e) {
      // Solo el "no lo conozco" del servidor se recuerda: un corte de la red
      // no dice nada del código, y el próximo escaneo vuelve a preguntar.
      if (e instanceof RespuestaConError && e.status === 404) losQueNoExisten.anotar(ean)
      return null
    }
  },
  /** Alimenta la base comunitaria (fire and forget al crear un producto). */
  registrar: (ean: string, nombre: string) => {
    losQueNoExisten.olvidar(ean)
    return http.post('/codigos-barras', { ean, nombre })
  },
}
