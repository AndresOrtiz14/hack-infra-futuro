import { cuerpoDeRespuesta } from '../lib/cuerpo-de-respuesta'
import { anotarSesionCerrada } from '../lib/aviso-al-entrar'
import {
  ErrorDelSistemaError,
  mensajeDeRespuesta,
  RespuestaConError,
  SinConexionError,
  textoDelServidor,
  TiempoAgotadoError,
} from './errores'
import { avisarBloqueo, codigoDeBloqueo, PlanNoVigenteError } from './bloqueo-del-plan'
import { conDetalle } from './error-con-detalle'
import { anotarError } from '../lib/analitica'

const BASE = import.meta.env.VITE_API_URL ?? '/api'

const K_ACCESS = 'gestio.accessToken'
const K_REFRESH = 'gestio.refreshToken'
const K_TENANT = 'gestio.tenant'
/** Dónde guarda el navegador el local elegido. Lo escuchan las otras pestañas (ver `lib/local-en-otra-pestana`). */
export const K_SUCURSAL = 'gestio.sucursal'

/**
 * Valor de `X-Sucursal` para mirar el negocio entero.
 *
 * Es una palabra y no la ausencia del header a propósito: "no mandé nada" y
 * "elegí ver todo" tienen que distinguirse, porque el vendedor con local
 * asignado no manda nada y NO está en consolidado.
 */
export const CONSOLIDADO = 'consolidado'

export const tokens = {
  get access() {
    return localStorage.getItem(K_ACCESS)
  },
  get refresh() {
    return localStorage.getItem(K_REFRESH)
  },
  get tenant() {
    return localStorage.getItem(K_TENANT)
  },
  /** El local elegido, o `null` si todavía no eligió (el backend decide). */
  get sucursal() {
    return localStorage.getItem(K_SUCURSAL)
  },
  setSucursal(sucursalId: string | null) {
    if (sucursalId === null) localStorage.removeItem(K_SUCURSAL)
    else localStorage.setItem(K_SUCURSAL, sucursalId)
  },
  set(access: string, refresh: string, tenant: string) {
    localStorage.setItem(K_ACCESS, access)
    localStorage.setItem(K_REFRESH, refresh)
    localStorage.setItem(K_TENANT, tenant)
    // El local es de la sesión anterior: si entra otra persona, o el mismo en
    // otra empresa, arrastrarlo lo dejaría vendiendo en un local que no es.
    localStorage.removeItem(K_SUCURSAL)
  },
  setAccess(access: string) {
    localStorage.setItem(K_ACCESS, access)
  },
  clear() {
    localStorage.removeItem(K_ACCESS)
    localStorage.removeItem(K_REFRESH)
    localStorage.removeItem(K_TENANT)
    localStorage.removeItem(K_SUCURSAL)
  },
}

/**
 * LA SESIÓN NUEVA QUE ENTREGA EL SERVIDOR, por ejemplo al cambiar la clave
 * propia: ahí el backend cierra todas las otras sesiones de esa persona y le
 * da a este equipo un par nuevo. Si no se guarda, el próximo pedido va con la
 * sesión vieja y la persona cae en "Hola de nuevo" justo después de cambiar su
 * clave.
 *
 * El negocio y el local no se tocan: es la misma persona en el mismo lugar.
 * Una respuesta sin el par (el backend de antes) no cambia nada. Devuelve si
 * guardó algo.
 */
export function guardarSesionNueva(respuesta: unknown): boolean {
  if (respuesta === null || typeof respuesta !== 'object') return false
  const { accessToken, refreshToken } = respuesta as { accessToken?: unknown; refreshToken?: unknown }
  if (typeof accessToken !== 'string' || accessToken === '') return false
  tokens.setAccess(accessToken)
  if (typeof refreshToken === 'string' && refreshToken !== '') localStorage.setItem(K_REFRESH, refreshToken)
  return true
}

/**
 * UN ARCHIVO BAJADO QUE NO PUEDE CORRER NADA.
 *
 * Una URL `blob:` vive en el mismo origen que la página: si el servidor
 * contestara HTML o SVG donde se esperaba un PDF o una foto, abrirlo en una
 * pestaña lo haría correr con la sesión de la persona. Por eso el blob sale
 * con el tipo que se espera (el PDF del comprobante) o, si es una imagen de
 * las que no ejecutan nada, con el suyo; cualquier otra cosa queda como datos
 * sueltos, que el navegador descarga en vez de mostrar.
 */
const IMAGENES_INOFENSIVAS = /^image\/(png|jpeg|gif|webp|bmp|avif)$/i

export function blobInofensivo(blob: Blob, tipo?: string): Blob {
  if (tipo !== undefined) return blob.type === tipo ? blob : new Blob([blob], { type: tipo })
  if (IMAGENES_INOFENSIVAS.test(blob.type)) return blob
  return new Blob([blob], { type: 'application/octet-stream' })
}

/**
 * `fetch` que, cuando no llega a ningún lado, dice "no pudimos conectarnos" en
 * vez de "Failed to fetch". Es la única puerta de salida al servidor: así todas
 * las pantallas hablan igual cuando el wifi se cae.
 */
async function pedir(url: string, init?: RequestInit, tiempoMaximoMs?: number): Promise<Response> {
  // UN TIEMPO MÁXIMO, solo para quien lo pide. Sin él, un pedido que el
  // servidor nunca contesta deja la pantalla esperando para siempre (el botón
  // de cobrar quedaba en "Cobrando" sin límite). Que venza no quiere decir que
  // el servidor no lo hizo: por eso es un error propio, que se reintenta igual.
  const corte = tiempoMaximoMs !== undefined ? new AbortController() : null
  const reloj = corte !== null ? setTimeout(() => corte.abort(), tiempoMaximoMs) : null
  try {
    return await fetch(url, corte !== null ? { ...init, signal: corte.signal } : init)
  } catch {
    // `anotarError` deja dicho qué fue, por si la pantalla lo muestra (ver `lib/analitica`).
    if (corte?.signal.aborted) throw anotarError(new TiempoAgotadoError())
    throw anotarError(new SinConexionError())
  } finally {
    if (reloj !== null) clearTimeout(reloj)
  }
}

/** Opciones de un pedido: las de siempre, más un tiempo máximo de espera opcional. */
export type OpcionesDePedido = RequestInit & { tiempoMaximoMs?: number }

/**
 * Lo que salió mal, en palabras: el mensaje del servidor si vino, y si no, uno nuestro.
 *
 * Además del mensaje viajan el status y el `code` del cuerpo (`RespuestaConError`),
 * para la pantalla que decide según la regla que chocó. Sigue siendo un `Error`
 * con el mismo mensaje: quien solo lo muestra no cambia en nada.
 */
async function errorDe(res: Response): Promise<Error> {
  let cuerpo: Record<string, unknown> | null = null
  try {
    const body: unknown = await res.json()
    if (body !== null && typeof body === 'object') cuerpo = body as Record<string, unknown>
  } catch {
    /* sin cuerpo JSON */
  }
  if (res.status >= 500) return anotarError(new ErrorDelSistemaError(res.status))
  // `message` es el sobre de siempre; algunas respuestas nuevas (los topes de
  // intentos) lo traen en `mensaje`. `textoDelServidor` lee los dos.
  const mensaje = textoDelServidor(cuerpo)
  const crudo = cuerpo?.code ?? cuerpo?.codigo
  const codigo = typeof crudo === 'string' ? crudo : null

  // EL PLAN, NO UN ERROR CUALQUIERA. Un negocio vencido o suspendido puede mirar
  // pero no escribir, y eso llega como 402. Se avisa a quien escucha (el aviso
  // de arriba vuelve a preguntar por el plan y ofrece ir a activarlo) y la
  // pantalla recibe un error que dice qué pasa, en vez de "error 402".
  const bloqueo = codigoDeBloqueo(res.status, codigo)
  if (bloqueo !== null) {
    avisarBloqueo(bloqueo)
    return anotarError(new PlanNoVigenteError(bloqueo))
  }
  // El error lleva las dos cosas: el cuerpo entero (lo lee la pantalla del
  // cobro, que necesita el id del intento que ya está andando) y el status con
  // el código pegados, que es como lo leen las demás pantallas.
  return anotarError(
    conDetalle(
      new RespuestaConError(mensajeDeRespuesta(res.status, mensaje), res.status, cuerpo),
      res.status,
      codigo,
    ),
  )
}

/**
 * "SALIR" TAMBIÉN EN EL SERVIDOR (19-10-2026): la renovación de esta sesión deja
 * de servir, aunque alguien la haya copiado. Se manda y no se espera: salir no
 * puede quedar colgado de la red, y `keepalive` deja que el pedido salga aunque
 * la página se vaya. Un servidor de antes contesta 404 y no pasa nada.
 */
export function cerrarLaSesionEnElServidor(refreshToken: string | null = tokens.refresh): void {
  if (!refreshToken) return
  try {
    void fetch(`${BASE}/auth/salir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Sin `fetch` (una prueba, un navegador raro) se sale igual.
  }
}

/** Cómo terminó una renovación: si se puede seguir, y si no, qué dijo el servidor. */
type Renovacion = { ok: true } | { ok: false; mensaje?: string }

async function refreshAccess(): Promise<Renovacion> {
  const refreshToken = tokens.refresh
  if (!refreshToken) return { ok: false }
  const res = await pedir(`${BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  })
  if (!res.ok) {
    // "Tu clave cambió" o "La sesión venció": la pantalla de entrar lo dice.
    const cuerpo: unknown = await res.json().catch(() => null)
    return { ok: false, mensaje: textoDelServidor(cuerpo) }
  }
  const data = (await res.json()) as { accessToken: string; refreshToken?: string }
  // SOLO SI NADIE CAMBIÓ LA SESIÓN MIENTRAS TANTO. Una renovación que salió con
  // la sesión de antes de cambiar la clave trae tokens que el servidor ya no
  // acepta: guardarlos encima de los nuevos sacaba a la persona. Si otra parte
  // ya dejó una sesión distinta, esa manda y esta respuesta se tira.
  if (tokens.refresh !== refreshToken) return tokens.access !== null ? { ok: true } : { ok: false }
  tokens.setAccess(data.accessToken)
  // LA RENOVACIÓN NUEVA SE GUARDA. Guardando solo el access, la renovación
  // vencía a los 7 días del login aunque se usara todo el día, y el cajero
  // caía en "Hola de nuevo" al tocar Cobrar. El servidor viejo no la manda:
  // en ese caso se queda la que había.
  if (data.refreshToken) localStorage.setItem(K_REFRESH, data.refreshToken)
  return { ok: true }
}

/**
 * EL CAMBIO DE SESIÓN EN CURSO.
 *
 * Al cambiar la clave propia el servidor corta en el acto todas las sesiones
 * de la persona, también la de este equipo, y le entrega una nueva. Entre que
 * el servidor cortó y que el front guardó la nueva, un pedido que saliera con
 * la vieja (la campana que pregunta sola, una pantalla que recarga) volvía con
 * 401, la renovación vieja también, y el cliente cerraba la sesión: la persona
 * caía en "Hola de nuevo" justo después de cambiar su clave.
 *
 * Por eso, mientras el cambio está en vuelo, ningún pedido nuevo sale: espera
 * y sale con la sesión nueva. Y el que ya había salido con la vieja y vuelve
 * con 401 espera a que termine y se repite con la nueva, sin renovar ni cerrar.
 */
let cambioDeSesion: Promise<void> | null = null

/**
 * Espera a que termine el cambio de sesión en curso. Quien llama mira antes si
 * hay uno (`cambioDeSesion !== null`): sin cambio en curso, el pedido sale en
 * el acto, sin pasar por una espera vacía.
 */
async function esperarCambioDeSesion(): Promise<void> {
  while (cambioDeSesion !== null) await cambioDeSesion
}

/**
 * Hace un pedido que entrega una sesión nueva (hoy, cambiar la clave propia)
 * con los demás pedidos esperando, y guarda esa sesión antes de soltarlos.
 * Devuelve la respuesta y si traía sesión para guardar.
 */
export async function pedirSesionNueva<T = unknown>(
  path: string,
  opciones: OpcionesDePedido,
): Promise<{ respuesta: T; guardada: boolean }> {
  await esperarCambioDeSesion()
  let soltar = () => {}
  cambioDeSesion = new Promise<void>((listo) => {
    soltar = listo
  })
  try {
    const respuesta = await pedirConSesion<T>(path, opciones, true, true)
    return { respuesta, guardada: guardarSesionNueva(respuesta) }
  } finally {
    cambioDeSesion = null
    soltar()
  }
}

/**
 * Después de un 401: si hay con qué repetir el pedido.
 *
 * Primero se mira si otra parte ya dejó una sesión distinta de la que llevó
 * este pedido (el cambio de clave, otra renovación): con esa se repite, sin
 * renovar nada. Si no, se renueva. `esElCambio` es el pedido que está
 * cambiando la sesión, que no puede esperarse a sí mismo.
 */
async function sesionParaReintentar(tokenUsado: string | null, esElCambio = false): Promise<Renovacion> {
  if (!esElCambio && cambioDeSesion !== null) await esperarCambioDeSesion()
  if (tokens.access !== null && tokens.access !== tokenUsado) return { ok: true }
  const renovacion = await refreshAccess()
  if (renovacion.ok) return renovacion
  // Un cambio de sesión pudo empezar mientras se renovaba: la renovación con
  // la sesión vieja ya no sirve, pero la nueva sí.
  if (!esElCambio && cambioDeSesion !== null) await esperarCambioDeSesion()
  if (tokens.access !== null && tokens.access !== tokenUsado) return { ok: true }
  return renovacion
}

/**
 * PARA UN PEDIDO HECHO A MANO, FUERA DE `api`, que volvió con 401: el
 * `/auth/me` del arranque. Renueva la sesión una vez, igual que `api`, y dice
 * si quedó con qué repetirlo. A diferencia de `api`, si no se pudo no limpia
 * nada ni manda a /login: eso lo decide quien preguntó.
 */
export async function renovarTrasUn401(tokenUsado: string | null): Promise<boolean> {
  return (await sesionParaReintentar(tokenUsado)).ok
}

/** Fetch autenticado. El tenant sale del token (no del header). En 401 intenta
 *  refrescar una vez; si falla, limpia y manda a /login. */
export async function api<T = unknown>(
  path: string,
  opciones: OpcionesDePedido = {},
  retry = true,
): Promise<T> {
  return pedirConSesion<T>(path, opciones, retry, false)
}

async function pedirConSesion<T>(
  path: string,
  opciones: OpcionesDePedido,
  retry: boolean,
  esElCambio: boolean,
): Promise<T> {
  if (!esElCambio && cambioDeSesion !== null) await esperarCambioDeSesion()
  const { tiempoMaximoMs, ...opts } = opciones
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers as Record<string, string> | undefined),
  }
  const tokenUsado = tokens.access
  if (tokenUsado) headers.Authorization = `Bearer ${tokenUsado}`
  // El local va en cada pedido. Al que tiene local asignado el backend le
  // ignora este header, así que mandarlo nunca puede sacarlo de su local.
  //
  // Un pedido puede traer su propio local (`enElLocal`): la nota de crédito
  // hecha desde "Todos los locales" se hace en el local que se eligió para la
  // devolución, sin mover a la persona de donde está mirando.
  if (tokens.sucursal && headers['X-Sucursal'] === undefined) headers['X-Sucursal'] = tokens.sucursal

  const res = await pedir(`${BASE}${path}`, { ...opts, headers }, tiempoMaximoMs)

  if (res.status === 401 && retry) {
    const habiaSesion = tokens.refresh !== null
    const renovacion = await sesionParaReintentar(tokenUsado, esElCambio)
    if (renovacion.ok) return pedirConSesion<T>(path, opciones, false, esElCambio)
    // Que la pantalla de entrar diga por qué cayó ahí (ver `lib/aviso-al-entrar`),
    // con las palabras del servidor si las mandó ("Tu clave cambió...").
    if (habiaSesion) anotarSesionCerrada(undefined, renovacion.mensaje)
    tokens.clear()
    window.location.href = '/login'
    throw new Error('Se cerró la sesión. Vuelve a entrar.')
  }

  if (!res.ok) throw await errorDe(res)

  // Muchos endpoints devuelven 200/201/204 sin cuerpo: parsear JSON a ciegas
  // los haría "fallar" (y un retry duplicaría la operación, p. ej. una entrada
  // de stock). Solo se parsea si hay contenido real, y un cuerpo que no es JSON
  // tampoco es un error: la entrada de stock contestaba `registrado` en texto.
  if (res.status === 204) return undefined as T
  return cuerpoDeRespuesta<T>(await res.text())
}

/**
 * Abre en una pestaña nueva un endpoint que devuelve un PDF (hoy el del
 * comprobante). No se puede usar `api()`: eso parsea la respuesta como JSON, y
 * un `window.open` directo tampoco sirve porque el token va en el header
 * `Authorization` y no en la URL. Así que se baja como blob y se abre desde
 * memoria.
 */
export async function abrirArchivo(path: string): Promise<void> {
  if (cambioDeSesion !== null) await esperarCambioDeSesion()
  const headers: Record<string, string> = {}
  const tokenUsado = tokens.access
  if (tokenUsado) headers.Authorization = `Bearer ${tokenUsado}`
  if (tokens.sucursal) headers['X-Sucursal'] = tokens.sucursal

  let res = await pedir(`${BASE}${path}`, { headers })
  if (res.status === 401 && (await sesionParaReintentar(tokenUsado)).ok) {
    if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`
    res = await pedir(`${BASE}${path}`, { headers })
  }
  if (!res.ok) throw await errorDe(res)

  const url = URL.createObjectURL(blobInofensivo(await res.blob(), 'application/pdf'))
  window.open(url, '_blank', 'noopener')
  // No se revoca al instante: la pestaña recién abierta todavía la está
  // leyendo. Un minuto alcanza y evita filtrar el blob para siempre.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * BAJA UN ARCHIVO DEL SERVIDOR Y LO GUARDA (19-10-2026, las ventas en Excel):
 * con la sesión y el local de siempre, renovando la sesión una vez si venció,
 * y con el nombre que manda el servidor. Como `abrirArchivo`, pero el archivo
 * se guarda en vez de abrirse en una pestaña.
 */
export async function bajarArchivo(path: string, nombrePorDefecto: string, tipo: string): Promise<void> {
  if (cambioDeSesion !== null) await esperarCambioDeSesion()
  const headers: Record<string, string> = {}
  const tokenUsado = tokens.access
  if (tokenUsado) headers.Authorization = `Bearer ${tokenUsado}`
  if (tokens.sucursal) headers['X-Sucursal'] = tokens.sucursal

  let res = await pedir(`${BASE}${path}`, { headers })
  if (res.status === 401 && (await sesionParaReintentar(tokenUsado)).ok) {
    if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`
    res = await pedir(`${BASE}${path}`, { headers })
  }
  if (!res.ok) throw await errorDe(res)

  const nombre = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? nombrePorDefecto
  const url = URL.createObjectURL(blobInofensivo(await res.blob(), tipo))
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombre
  document.body.appendChild(enlace)
  enlace.click()
  enlace.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Baja un endpoint binario y lo devuelve como URL de objeto para meterlo en un
 * `<img>` (hoy, el timbre PDF417 del ticket). Un 404 devuelve `null` en vez de
 * lanzar: "todavía no hay timbre" es un estado normal del flujo asíncrono del
 * SII, no un error que mostrarle a nadie.
 *
 * El que la usa la revoca cuando termina (`URL.revokeObjectURL`).
 */
export async function bajarComoUrl(path: string): Promise<string | null> {
  if (cambioDeSesion !== null) await esperarCambioDeSesion()
  const headers: Record<string, string> = {}
  const tokenUsado = tokens.access
  if (tokenUsado) headers.Authorization = `Bearer ${tokenUsado}`
  if (tokens.sucursal) headers['X-Sucursal'] = tokens.sucursal

  let res = await pedir(`${BASE}${path}`, { headers })
  if (res.status === 401 && (await sesionParaReintentar(tokenUsado)).ok) {
    if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`
    res = await pedir(`${BASE}${path}`, { headers })
  }
  if (res.status === 404) return null
  if (!res.ok) return null
  return URL.createObjectURL(blobInofensivo(await res.blob()))
}

/**
 * Sube UN archivo por multipart (hoy, la foto del voucher de Transbank). No se
 * puede usar `api()`: eso manda JSON y fija el `Content-Type`; acá el navegador
 * arma el boundary solo. Devuelve el JSON de la respuesta.
 */
export async function subirArchivo<T = unknown>(
  path: string,
  campo: string,
  archivo: Blob,
  nombre: string,
  metodo: 'PUT' | 'POST' = 'PUT',
): Promise<T> {
  const cuerpo = new FormData()
  cuerpo.append(campo, archivo, nombre)
  if (cambioDeSesion !== null) await esperarCambioDeSesion()
  const headers: Record<string, string> = {}
  const tokenUsado = tokens.access
  if (tokenUsado) headers.Authorization = `Bearer ${tokenUsado}`
  if (tokens.sucursal) headers['X-Sucursal'] = tokens.sucursal
  let res = await pedir(`${BASE}${path}`, { method: metodo, headers, body: cuerpo })
  if (res.status === 401 && (await sesionParaReintentar(tokenUsado)).ok) {
    if (tokens.access) headers.Authorization = `Bearer ${tokens.access}`
    res = await pedir(`${BASE}${path}`, { method: metodo, headers, body: cuerpo })
  }
  if (!res.ok) throw await errorDe(res)
  return cuerpoDeRespuesta<T>(await res.text())
}

/**
 * Las cabeceras para hacer UN pedido parado en otro local. Solo cambia algo para
 * quien puede elegir local (el admin): al que tiene uno asignado el backend le
 * ignora el header.
 */
export function enElLocal(sucursalId: string | null | undefined): { headers?: Record<string, string> } {
  return sucursalId ? { headers: { 'X-Sucursal': sucursalId } } : {}
}

export const http = {
  get: <T>(p: string) => api<T>(p),
  post: <T>(p: string, body?: unknown, extra?: { tiempoMaximoMs?: number }) =>
    api<T>(p, { method: 'POST', body: body ? JSON.stringify(body) : undefined, ...extra }),
  patch: <T>(p: string, body?: unknown) =>
    api<T>(p, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  put: <T>(p: string, body?: unknown) =>
    api<T>(p, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  del: <T>(p: string) => api<T>(p, { method: 'DELETE' }),
}
