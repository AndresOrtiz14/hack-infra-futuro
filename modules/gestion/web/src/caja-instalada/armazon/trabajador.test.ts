import { describe, expect, it } from 'vitest'
import { ARCHIVO_DEL_TRABAJADOR, armazonDeLaCaja, esElTrozoDeLaCaja, hojasDeLetrasDel, PAGINA_DE_LA_CAJA, type PiezaDelArmado } from './lista'
import { ALCANCE_DEL_TRABAJADOR, DIRECCION_DEL_TRABAJADOR } from './registrar'
import { crearTrabajador, esRutaDeLaCaja, estrategiaPara, letrasDeLaHoja } from './trabajador'

/*
 * EL ARMAZÓN DE LA CAJA (30-10-2026): recargar sin internet abre la caja en
 * cualquiera de sus rutas, el API nunca se guarda, el resto del sistema no
 * pasa por acá y la versión nueva se toma sola al recargar con internet.
 */

const ORIGEN = 'https://higestio.com'
const HOJA = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;600&display=swap'
const LETRA = 'https://fonts.gstatic.com/s/manrope/v1/letra.woff2'

/**
 * Un CacheStorage en memoria, con lo justo que usa el trabajador. Respeta
 * `Vary: Origin` como el de verdad: lo guardado sin `Origin` no calza con un
 * pedido que lo trae, salvo con `ignoreVary`.
 */
function cachesFalsos(red: (url: string) => Promise<Response>) {
  const tiendas = new Map<string, Map<string, Response>>()
  const clave = (r: RequestInfo | URL) => (typeof r === 'string' ? new URL(r, ORIGEN).toString() : r instanceof URL ? r.toString() : r.url)
  const cache = (nombre: string) => ({
    match: async (r: RequestInfo | URL, opciones: CacheQueryOptions = {}) => {
      const guardada = tiendas.get(nombre)?.get(clave(r))
      if (!guardada) return undefined
      const varia = (guardada.headers.get('Vary') ?? '').toLowerCase().includes('origin')
      if (varia && !opciones.ignoreVary && typeof r === 'object' && 'headers' in r && r.headers.get('Origin')) return undefined
      return guardada.clone()
    },
    put: async (r: RequestInfo | URL, respuesta: Response) => void tiendas.get(nombre)!.set(clave(r), respuesta.clone()),
    addAll: async (pedidos: Request[]) => {
      for (const p of pedidos) {
        const respuesta = await red(p.url)
        if (!respuesta.ok) throw new TypeError(`no se pudo guardar ${p.url}`)
        tiendas.get(nombre)!.set(p.url, respuesta)
      }
    },
  })
  const caches = {
    open: async (nombre: string) => {
      if (!tiendas.has(nombre)) tiendas.set(nombre, new Map())
      return cache(nombre)
    },
    keys: async () => [...tiendas.keys()],
    delete: async (nombre: string) => tiendas.delete(nombre),
  } as unknown as CacheStorage
  return { caches, tiendas }
}

/** La red: lo que diga `contenido`, o caída. Toda ruta sin punto devuelve el index.html, como el servidor de las pantallas. */
function unaRed(contenido: Record<string, string>) {
  const estado = { hay: true, pedidos: [] as string[] }
  const fetch = async (pedido: RequestInfo | URL): Promise<Response> => {
    const url = typeof pedido === 'string' ? new URL(pedido, ORIGEN).toString() : pedido instanceof URL ? pedido.toString() : pedido.url
    estado.pedidos.push(url)
    if (!estado.hay) throw new TypeError('Failed to fetch')
    const ruta = url.startsWith(ORIGEN) ? new URL(url).pathname : url
    const cuerpo = contenido[ruta] ?? (url.startsWith(ORIGEN) && !ruta.includes('.') ? contenido['/index.html'] : undefined)
    return cuerpo === undefined ? new Response('no', { status: 404 }) : new Response(cuerpo, { status: 200, headers: { Vary: 'Origin' } })
  }
  return { estado, fetch }
}

/** Node no deja armar un Request de navegación: basta con lo que mira el trabajador. */
const navegar = (ruta: string) => ({ url: `${ORIGEN}${ruta}`, mode: 'navigate', method: 'GET' }) as unknown as Request
const pedir = (url: string, init: RequestInit = {}) => new Request(url.startsWith('http') ? url : `${ORIGEN}${url}`, init)

function armar(version: string, contenido: Record<string, string>, armazon: string[], esperaMs = 50) {
  const red = unaRed(contenido)
  const { caches, tiendas } = cachesFalsos((url) => red.fetch(url))
  const trabajador = crearTrabajador({ version, armazon, hojasDeLetras: [HOJA], origen: ORIGEN, caches, fetch: red.fetch, esperaMs })
  return { red, caches, tiendas, trabajador }
}

const V1 = {
  '/index.html': '<script src="/assets/index-v1.js"></script>',
  '/assets/index-v1.js': 'v1',
  '/assets/CajaInstalada-v1.js': 'la caja v1',
  '/favicon.png': 'icono',
  [HOJA]: `@font-face{src:url(${LETRA})}`,
  [LETRA]: 'letra',
}
const ARMAZON_V1 = ['/assets/CajaInstalada-v1.js', '/assets/index-v1.js', '/caja-instalada', '/favicon.png']

describe('qué pasa por el trabajador y qué no', () => {
  it('el API nunca: ni en este origen, ni en el dominio del API, ni lo que no es GET', () => {
    expect(estrategiaPara(new URL(`${ORIGEN}/api/productos`), ORIGEN, 'cors', 'GET')).toBeNull()
    expect(estrategiaPara(new URL(`${ORIGEN}/api`), ORIGEN, 'cors', 'GET')).toBeNull()
    expect(estrategiaPara(new URL('https://api.higestio.com/api/productos'), ORIGEN, 'cors', 'GET')).toBeNull()
    expect(estrategiaPara(new URL(`${ORIGEN}/assets/index-v1.js`), ORIGEN, 'cors', 'POST')).toBeNull()
    expect(estrategiaPara(new URL(`${ORIGEN}/sw-caja.js`), ORIGEN, 'same-origin', 'GET')).toBeNull()
    const { trabajador } = armar('v1', V1, ARMAZON_V1)
    expect(trabajador.responder(pedir('/api/ventas/de-la-caja', { method: 'POST', body: '{}' }))).toBeNull()
    expect(trabajador.responder(pedir('/api/productos'))).toBeNull()
  })

  it('solo las pantallas de la caja: el resto del sistema va a la red tal cual', () => {
    expect(estrategiaPara(new URL(`${ORIGEN}/caja-instalada`), ORIGEN, 'navigate', 'GET')).toBe('pantalla')
    expect(estrategiaPara(new URL(`${ORIGEN}/caja-instalada/historial`), ORIGEN, 'navigate', 'GET')).toBe('pantalla')
    expect(estrategiaPara(new URL(`${ORIGEN}/ventas`), ORIGEN, 'navigate', 'GET')).toBeNull()
    expect(estrategiaPara(new URL(`${ORIGEN}/caja`), ORIGEN, 'navigate', 'GET')).toBeNull()
    expect(esRutaDeLaCaja('/caja-instalada-vieja')).toBe(false)
    // Lo de public que no es un ícono (videos, fotos de la vitrina) no se guarda.
    expect(estrategiaPara(new URL(`${ORIGEN}/aprende/vender.mp4`), ORIGEN, 'no-cors', 'GET')).toBeNull()
    expect(estrategiaPara(new URL(`${ORIGEN}/favicon.png`), ORIGEN, 'no-cors', 'GET')).toBe('icono')
    expect(estrategiaPara(new URL(`${ORIGEN}/assets/x.js`), ORIGEN, 'cors', 'GET')).toBe('inmutable')
    expect(estrategiaPara(new URL(HOJA), ORIGEN, 'no-cors', 'GET')).toBe('letras')
    expect(letrasDeLaHoja(`@font-face{src:url(${LETRA}) format('woff2')}`)).toEqual([LETRA])
  })
})

describe('sin internet', () => {
  it('recargar en cualquier ruta de la caja abre la pantalla guardada, también el historial', async () => {
    const { red, trabajador } = armar('v1', V1, ARMAZON_V1)
    await trabajador.instalar()
    await trabajador.activar()
    red.estado.hay = false
    for (const ruta of ['/caja-instalada', '/caja-instalada/historial', '/caja-instalada/caja']) {
      const r = await trabajador.responder(navegar(ruta))!
      expect(await r.text()).toBe(V1['/index.html'])
    }
    expect(await (await trabajador.responder(pedir('/assets/CajaInstalada-v1.js'))!).text()).toBe('la caja v1')
  })

  /** Un trabajador ya instalado con la v1, y otro sobre lo mismo guardado con la red que se pida. */
  async function instaladoY(fetch: (pedido: RequestInfo | URL) => Promise<Response>) {
    const red = unaRed(V1)
    const { caches } = cachesFalsos(red.fetch)
    const base = { version: 'v1', armazon: ARMAZON_V1, hojasDeLetras: [], origen: ORIGEN, caches, esperaMs: 20 }
    await crearTrabajador({ ...base, fetch: red.fetch }).instalar()
    return crearTrabajador({ ...base, fetch })
  }

  it('una red que no contesta es igual a no tener red: abre la guardada pasado el tope', async () => {
    const trabajador = await instaladoY(() => new Promise<Response>(() => {}))
    expect(await (await trabajador.responder(navegar('/caja-instalada/historial'))!).text()).toBe(V1['/index.html'])
  })

  it('el servidor de las pantallas caído (502) abre la guardada', async () => {
    const trabajador = await instaladoY(async () => new Response('caído', { status: 502 }))
    expect(await (await trabajador.responder(navegar('/caja-instalada'))!).text()).toBe(V1['/index.html'])
  })

  it('las letras se guardan al instalar y salen sin red', async () => {
    const { red, trabajador } = armar('v1', V1, ARMAZON_V1)
    await trabajador.instalar()
    red.estado.hay = false
    expect(await (await trabajador.responder(pedir(LETRA))!).text()).toBe('letra')
  })
})

describe('la versión nueva', () => {
  it('con internet la pantalla viene de la red y trae los archivos nuevos; el armazón viejo se borra', async () => {
    const V2 = { ...V1, '/index.html': '<script src="/assets/index-v2.js"></script>', '/assets/index-v2.js': 'v2' }
    let red = unaRed(V1)
    const { caches, tiendas } = cachesFalsos((url) => red.fetch(url))
    const viejo = crearTrabajador({ version: 'v1', armazon: ARMAZON_V1, hojasDeLetras: [], origen: ORIGEN, caches, fetch: (p) => red.fetch(p) })
    await viejo.instalar()
    await viejo.activar()
    // Se publica la v2 y la caja se recarga con internet.
    red = unaRed(V2)
    const nuevo = crearTrabajador({
      version: 'v2',
      armazon: ['/assets/index-v2.js', '/caja-instalada'],
      hojasDeLetras: [],
      origen: ORIGEN,
      caches,
      fetch: (p) => red.fetch(p),
    })
    await nuevo.instalar()
    await nuevo.activar()
    expect([...tiendas.keys()].filter((n) => n.startsWith('higestio-caja-armazon-'))).toEqual(['higestio-caja-armazon-v2'])
    expect(await (await nuevo.responder(navegar('/caja-instalada'))!).text()).toBe(V2['/index.html'])
    // Y sin internet, la que queda guardada es la nueva.
    red.estado.hay = false
    expect(await (await nuevo.responder(navegar('/caja-instalada/historial'))!).text()).toBe(V2['/index.html'])
  })
})

describe('la lista del armazón', () => {
  const pieza = (p: Partial<PiezaDelArmado>): PiezaDelArmado => ({ tipo: 'chunk', ...p })

  it('la entrada y el trozo de la caja con lo que importan y su CSS; no las pantallas del sistema ni el trabajador', () => {
    const piezas: Record<string, PiezaDelArmado> = {
      'assets/index-a1.js': pieza({ esEntrada: true, importa: ['assets/jsx-b2.js'], css: ['assets/index-c3.css'] }),
      'assets/jsx-b2.js': pieza({}),
      'assets/CajaInstalada-d4.js': pieza({ modulo: '/repo/src/caja-instalada/CajaInstalada.tsx', importa: ['assets/Ticket-e5.js', 'assets/jsx-b2.js'] }),
      'assets/Ticket-e5.js': pieza({ recursos: ['assets/logo-f6.png'] }),
      'assets/POS-g7.js': pieza({ modulo: '/repo/src/pages/POS.tsx', importa: ['assets/Ticket-e5.js'] }),
      'assets/index-c3.css': { tipo: 'asset' },
      'assets/CajaInstalada-d4.js.map': { tipo: 'asset' },
      'sw-caja.js': pieza({ esEntrada: true }),
      'index.html': { tipo: 'asset' },
    }
    expect(armazonDeLaCaja(piezas, ['favicon.png', 'favicon.svg', 'aprende/vender.mp4', 'vitrina/foto.webp'])).toEqual([
      '/assets/CajaInstalada-d4.js',
      '/assets/Ticket-e5.js',
      '/assets/index-a1.js',
      '/assets/index-c3.css',
      '/assets/jsx-b2.js',
      '/assets/logo-f6.png',
      '/caja-instalada',
      '/favicon.png',
      '/favicon.svg',
    ])
  })

  it('reconoce el trozo de la caja por su archivo, también en Windows', () => {
    expect(esElTrozoDeLaCaja('/repo/src/caja-instalada/CajaInstalada.tsx')).toBe(true)
    expect(esElTrozoDeLaCaja('C:\\repo\\src\\caja-instalada\\CajaInstalada.tsx')).toBe(true)
    expect(esElTrozoDeLaCaja('/repo/src/pages/Caja.tsx')).toBe(false)
    expect(esElTrozoDeLaCaja(null)).toBe(false)
  })

  it('la caja registra el mismo archivo que arma Vite, con alcance solo en la caja', () => {
    expect(DIRECCION_DEL_TRABAJADOR).toBe(`/${ARCHIVO_DEL_TRABAJADOR}`)
    expect(ALCANCE_DEL_TRABAJADOR).toBe(PAGINA_DE_LA_CAJA)
  })

  it('saca las hojas de letras del index.html', () => {
    expect(hojasDeLetrasDel(`<link href="${HOJA.replace(/&/g, '&amp;')}" rel="stylesheet" />`)).toEqual([HOJA])
  })
})
