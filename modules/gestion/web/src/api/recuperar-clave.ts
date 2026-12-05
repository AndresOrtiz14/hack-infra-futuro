import { resolverEmpresa, SinConexionError } from './config'
import { mensajeDeRespuesta, textoDelServidor } from './errores'
import { anotarError } from '../lib/analitica'

const BASE = import.meta.env.VITE_API_URL ?? '/api'

/**
 * LAS TRES LLAMADAS DEL CORREO, todas SIN sesión.
 *
 * Van con `fetch` pelado y no por `http` (el cliente con token) a propósito:
 * quien recupera su clave justamente NO puede entrar, y quien confirma su
 * correo puede estar haciéndolo desde el teléfono, en otro navegador, sin
 * haber iniciado sesión nunca. Meterles el interceptor de sesión los mandaría
 * al login en el mejor caso y a un refresh imposible en el peor.
 *
 * El manejo de errores sigue el criterio del resto del borde: `fetch` solo
 * lanza cuando NO llegó a preguntar, y eso es `SinConexionError` — distinto de
 * "el servidor contestó que no". Confundirlos manda a la persona a buscar el
 * problema donde no está.
 */
async function pedir<T>(ruta: string, cuerpo: unknown, tenantId?: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${ruta}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(tenantId ? { 'X-Tenant': tenantId } : {}),
      },
      body: JSON.stringify(cuerpo),
    })
  } catch {
    throw new SinConexionError()
  }
  const datos: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    // El backend manda el mensaje en español (una clave demasiado común, el
    // enlace vencido, demasiados intentos): ese es el que se muestra. Si no
    // vino, uno nuestro según qué pasó.
    const codigo = (datos as { code?: unknown } | null)?.code
    throw anotarError(new Error(mensajeDeRespuesta(res.status, textoDelServidor(datos))), {
      status: res.status,
      codigo: typeof codigo === 'string' ? codigo : null,
    })
  }
  return datos as T
}

/**
 * Pide el enlace para poner una contraseña nueva.
 *
 * Contesta lo MISMO exista o no ese correo (lo decide el backend): decir "ese
 * correo no está registrado" dejaría que cualquiera averigüe quién es cliente
 * nuestro probando direcciones. La pantalla tiene que respetar eso y no
 * inventar un "no existe" que el servidor no dijo.
 */
export async function pedirEnlaceDeRecuperacion(
  empresa: string,
  email: string,
): Promise<{ mensaje: string }> {
  // Con empresa, el subdominio se resuelve al tenantId y viaja por `X-Tenant`,
  // igual que en el login, y el servidor busca entre los usuarios DE ESE
  // negocio. Sin empresa (la persona no se acuerda), no se manda nada y el
  // servidor busca el correo en todos los negocios: le llega un enlace por
  // cada uno donde trabaje.
  if (empresa.trim() === '') return pedir('/auth/olvide-mi-clave', { email })
  const negocio = await resolverEmpresa(empresa.trim())
  return pedir('/auth/olvide-mi-clave', { empresa: empresa.trim(), email }, negocio.id)
}

/**
 * Cambia la contraseña con el token que venía en el enlace del correo.
 *
 * SIN cabecera de negocio a propósito: el token se busca por su hash entre
 * todos, y el repositorio devuelve a qué negocio pertenece para que el caso de
 * uso abra el contexto correcto. Pedirle el negocio a quien viene del correo
 * sería pedirle un dato que no tiene a mano.
 */
export function ponerClaveNueva(token: string, password: string): Promise<{ mensaje: string }> {
  return pedir('/auth/nueva-clave', { token, password })
}

/** Confirma que el correo es de quien dice ser. Devuelve cuál se confirmó. */
export function confirmarCorreo(token: string): Promise<{ email: string | null }> {
  return pedir('/auth/verificar-correo', { token })
}
