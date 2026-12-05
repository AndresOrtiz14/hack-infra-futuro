import { ARCHIVO_DEL_TRABAJADOR, PAGINA_DE_LA_CAJA } from './lista'

/**
 * EL ARMAZÓN DE LA CAJA, GUARDADO EN EL COMPUTADOR (30-10-2026).
 *
 * Sin esto, la caja que se recarga sin internet (alguien apretó F5, el
 * programa se reinició, Windows se actualizó) muestra la página de error del
 * navegador, y el local se queda sin poder vender aunque la cola de ventas
 * esté guardada. Con esto, el service worker guarda el armazón (la pantalla
 * de la caja, sus archivos de JS y CSS y las letras) y la caja abre igual; los
 * datos para vender los pone `lib/lo-ultimo.ts` desde IndexedDB.
 *
 * Es la idea del armazón del restaurant (`higestio-restaurant/web/src/armazon`),
 * con dos diferencias:
 *
 * - **Solo controla la caja.** Se registra con `scope: '/caja-instalada'`: el
 *   resto del sistema no queda en sus manos, y si algo de acá fallara, el
 *   mostrador, las ventas y los informes no se enteran. Igual revisa la ruta
 *   de cada navegación, por si un día lo registran con otro alcance.
 * - **No guarda todo el armado** (ver `lista.ts`): la entrada y el trozo de la
 *   caja al instalarse, y lo demás solo si la caja lo pide con internet.
 *
 * TRES REGLAS, las mismas del restaurant:
 *
 * - **El API nunca se guarda.** Ni `/api` en el mismo origen ni el API en
 *   otro dominio (`VITE_API_URL`): pasa derecho a la red, sin tocarlo. Un dato
 *   viejo que parece nuevo es peor que ninguno; lo que se sabe sin internet lo
 *   guarda la caja aparte y sabe que es viejo.
 * - **La versión nueva se toma sola al recargar.** La pantalla se pide
 *   primero a la red (con un tope de espera, para que una red que no contesta
 *   no deje la caja en blanco) y solo sin red sale la guardada. Como los
 *   archivos de Vite llevan el hash en el nombre, la pantalla nueva trae los
 *   suyos. El trabajador nuevo se activa al tiro y borra el armazón anterior.
 * - **Lo que lleva hash no cambia nunca**: se sirve de lo guardado sin
 *   preguntar.
 *
 * Aquí está todo lo que decide, sin el `self` del trabajador, para poder
 * probarlo. Lo enchufa `sw.ts` y lo arma `vite.config.ts`.
 */

export type Estrategia = 'pantalla' | 'inmutable' | 'icono' | 'letras'

const HOSTS_DE_LAS_LETRAS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com'])
const PREFIJO = 'higestio-caja-armazon-'
const LETRAS = 'higestio-caja-letras'
/** Lo que se espera a la red por la pantalla antes de servir la guardada. */
export const ESPERA_DE_LA_RED_MS = 4_000

/** ¿La ruta es de la caja? `/caja-instalada` y lo de adentro, no `/caja` (la Caja del sistema) ni `/caja-instalada-x`. */
export function esRutaDeLaCaja(ruta: string): boolean {
  return ruta === PAGINA_DE_LA_CAJA || ruta.startsWith(`${PAGINA_DE_LA_CAJA}/`)
}

/** Qué hacer con un pedido. `null`: no se toca, va a la red tal cual (el API, lo que no es GET, lo que no es de la caja). */
export function estrategiaPara(url: URL, origen: string, modo: string, metodo: string): Estrategia | null {
  if (metodo !== 'GET') return null
  if (HOSTS_DE_LAS_LETRAS.has(url.hostname)) return 'letras'
  if (url.origin !== origen) return null
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return null
  if (url.pathname === `/${ARCHIVO_DEL_TRABAJADOR}`) return null
  if (modo === 'navigate') return esRutaDeLaCaja(url.pathname) ? 'pantalla' : null
  if (url.pathname.startsWith('/assets/')) return 'inmutable'
  if (/^\/favicon[^/]*\.(png|svg|ico)$/.test(url.pathname)) return 'icono'
  return null
}

/** Las direcciones de las letras dentro de la hoja de Google Fonts. */
export function letrasDeLaHoja(css: string): string[] {
  return [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1]).filter((u) => u.startsWith('https://'))
}

export interface Trabajador {
  instalar(): Promise<void>
  activar(): Promise<void>
  responder(pedido: Request): Promise<Response> | null
}

export function crearTrabajador({
  version,
  armazon,
  hojasDeLetras,
  origen,
  caches,
  fetch,
  esperaMs = ESPERA_DE_LA_RED_MS,
}: {
  version: string
  /** Lo que se guarda al instalar (ver `lista.ts`). */
  armazon: readonly string[]
  /** Las hojas de Google Fonts que pide la pantalla: se guardan con sus letras, si hay red. */
  hojasDeLetras: readonly string[]
  origen: string
  caches: CacheStorage
  fetch: (pedido: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  esperaMs?: number
}): Trabajador {
  const nombre = `${PREFIJO}${version}`

  /**
   * Lo guardado de este armazón o, si no está, de cualquiera anterior (un
   * archivo viejo sirve más que ninguno). Sin mirar `Vary`: lo guardado al
   * instalar se pidió sin el encabezado `Origin` que sí lleva el script de la
   * página, y un servidor que contesta `Vary: Origin` haría que no calzara
   * nunca (le pasó al restaurant: la versión nueva no abría sin internet).
   */
  async function guardado(pedido: Request | string): Promise<Response | undefined> {
    const propio = await (await caches.open(nombre)).match(pedido, { ignoreVary: true })
    if (propio) return propio
    for (const otro of (await caches.keys()).filter((n) => n.startsWith(PREFIJO) && n !== nombre)) {
      const viejo = await (await caches.open(otro)).match(pedido, { ignoreVary: true })
      if (viejo) return viejo
    }
    return undefined
  }

  async function guardar(clave: Request | string, respuesta: Response, cache = nombre): Promise<void> {
    try {
      await (await caches.open(cache)).put(clave, respuesta)
    } catch {
      /* el disco lleno no es motivo para no mostrar la caja */
    }
  }

  /** La red, pero con un tope: una red que no contesta es igual a no tener red. */
  function redConTope(pedido: Request): Promise<Response> {
    return new Promise((resolver, rechazar) => {
      const reloj = setTimeout(() => rechazar(new Error('la red no contestó')), esperaMs)
      fetch(pedido).then(
        (r) => {
          clearTimeout(reloj)
          resolver(r)
        },
        (e) => {
          clearTimeout(reloj)
          rechazar(e)
        },
      )
    })
  }

  /**
   * LA PANTALLA, PRIMERO DE LA RED. Toda ruta de la caja (`/caja-instalada`,
   * `/caja-instalada/historial`, la que sea) devuelve el mismo `index.html`, y
   * se guarda bajo un solo nombre: así recargar sin internet en el historial
   * abre el historial, aunque nunca se haya entrado a él con internet.
   */
  async function pantallaPrimeroLaRed(pedido: Request): Promise<Response> {
    try {
      // Revalidando (`no-cache`): si algo en el camino deja guardado el
      // index.html, igual se pregunta si hay uno nuevo. Se pide la misma
      // dirección como página, no la navegación misma, que no deja cambiarle
      // cómo usa la caché del navegador.
      const respuesta = await redConTope(
        new Request(pedido.url, { cache: 'no-cache', credentials: 'same-origin', headers: { Accept: 'text/html' } }),
      )
      if (respuesta.ok) await guardar(PAGINA_DE_LA_CAJA, respuesta.clone())
      // El servidor de las pantallas caído (un 502 mientras se publica) es lo
      // mismo que no tener red: abre la guardada.
      if (respuesta.status >= 500) {
        const guardada = await guardado(PAGINA_DE_LA_CAJA)
        if (guardada) return guardada
      }
      return respuesta
    } catch (error) {
      const guardada = await guardado(PAGINA_DE_LA_CAJA)
      if (guardada) return guardada
      throw error
    }
  }

  async function primeroLoGuardado(pedido: Request): Promise<Response> {
    const ya = await guardado(pedido)
    if (ya) return ya
    const respuesta = await fetch(pedido)
    if (respuesta.ok) await guardar(pedido, respuesta.clone())
    return respuesta
  }

  /** Lo guardado al tiro, y por detrás se pone al día para la próxima. */
  async function guardadoYPonerAlDia(pedido: Request, cache: string): Promise<Response> {
    const abierto = await caches.open(cache)
    const ya = await abierto.match(pedido, { ignoreVary: true })
    const deLaRed = fetch(pedido)
      .then(async (r) => {
        if (r.ok || r.type === 'opaque') await guardar(pedido, r.clone(), cache)
        return r
      })
      .catch(() => undefined)
    if (ya) return ya
    const respuesta = await deLaRed
    if (respuesta) return respuesta
    throw new Error('sin red y sin nada guardado')
  }

  return {
    async instalar() {
      const cache = await caches.open(nombre)
      await cache.addAll(armazon.map((u) => new Request(new URL(u, origen).toString(), { cache: 'reload' })))
      // Las letras, si hay red: sin ellas la caja abre igual, con la letra del sistema.
      for (const hoja of hojasDeLetras) {
        try {
          const respuesta = await fetch(hoja, { mode: 'cors' })
          if (!respuesta.ok) continue
          await guardar(hoja, respuesta.clone(), LETRAS)
          for (const letra of letrasDeLaHoja(await respuesta.text())) {
            const archivo = await fetch(letra, { mode: 'cors' }).catch(() => null)
            if (archivo?.ok) await guardar(letra, archivo, LETRAS)
          }
        } catch {
          /* sin red al instalar: las letras se guardan la primera vez que se pidan */
        }
      }
    },

    async activar() {
      for (const viejo of (await caches.keys()).filter((n) => n.startsWith(PREFIJO) && n !== nombre)) await caches.delete(viejo)
    },

    responder(pedido) {
      switch (estrategiaPara(new URL(pedido.url), origen, pedido.mode, pedido.method)) {
        case 'pantalla':
          return pantallaPrimeroLaRed(pedido)
        case 'inmutable':
          return primeroLoGuardado(pedido)
        case 'icono':
          return guardadoYPonerAlDia(pedido, nombre)
        case 'letras':
          return guardadoYPonerAlDia(pedido, LETRAS)
        default:
          return null
      }
    },
  }
}
