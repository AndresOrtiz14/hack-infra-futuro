import { http, tokens } from './client'
import { SinConexionError } from './errores'

const BASE = import.meta.env.VITE_API_URL ?? '/api'

/**
 * LA CUENTA PROPIA, con sesión.
 *
 * Las rutas van juntas y con nombre: si el backend las mueve, se cambia una
 * línea acá y no se sale a buscarlas por las pantallas.
 */
export const RUTAS_DE_LA_CUENTA = {
  yo: '/auth/me',
  reenviarConfirmacion: '/auth/reenviar-confirmacion',
} as const

/** Lo que contestó el servidor, sin interpretar. Lo lee `leerRespuestaDelReenvio`. */
export interface RespuestaDelServidor {
  status: number
  cuerpo: unknown
}

async function postConLaSesion(ruta: string): Promise<Response> {
  const headers: Record<string, string> = {}
  if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`
  try {
    return await fetch(`${BASE}${ruta}`, { method: 'POST', headers })
  } catch {
    throw new SinConexionError()
  }
}

export const cuentaApi = {
  /**
   * MANDA DE NUEVO EL ENLACE PARA CONFIRMAR EL CORREO PROPIO.
   *
   * VA CON `fetch` Y NO CON `http`, a propósito: el cliente común convierte el
   * error en un texto y el código se pierde, y acá dos 409 piden cosas
   * distintas. `CORREO_YA_CONFIRMADO` quiere decir que no hace falta, y
   * `CORREO_NO_CONFIGURADO` que este sistema todavía no manda correos. Por eso
   * devuelve la respuesta cruda y no lanza por un "no" del servidor: solo lanza
   * cuando no llegó a preguntar.
   *
   * La sesión se trata como en el resto: si el token venció (401), se renueva
   * pidiendo `/auth/me` por el cliente común, que sabe hacerlo (y si no puede,
   * manda a entrar), y se intenta una vez más. Un 401 no llegó a mandar nada,
   * así que repetir no duplica el correo.
   */
  async reenviarConfirmacion(): Promise<RespuestaDelServidor> {
    let res = await postConLaSesion(RUTAS_DE_LA_CUENTA.reenviarConfirmacion)
    if (res.status === 401) {
      await http.get(RUTAS_DE_LA_CUENTA.yo)
      res = await postConLaSesion(RUTAS_DE_LA_CUENTA.reenviarConfirmacion)
    }
    const cuerpo: unknown = res.status === 204 ? null : await res.json().catch(() => null)
    return { status: res.status, cuerpo }
  },
}
