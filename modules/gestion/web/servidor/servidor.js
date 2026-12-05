/**
 * El servidor de dist, sin escuchar todavía: `index.js` lo pone a andar y los
 * tests lo levantan contra una carpeta de prueba.
 *
 * Reemplaza a `serve -s`, que mandaba index.html con un 200 a cualquier ruta
 * inexistente (ver rutas-publicas.js), y le pone a cada respuesta las
 * cabeceras de seguridad de cabeceras.js.
 *
 * Además decide qué puede guardar Google (indexacion.js) y, en las páginas
 * públicas de higestio.com, contesta el cascarón con su título, su
 * descripción y su tarjeta para compartir (metadatos.js).
 */
import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { join, normalize } from 'node:path'
import handler from 'serve-handler'
import { esRutaDeLaApp } from './rutas-publicas.js'
import { HOST_CANONICO, normalizarHost, reglaDeIndexacion } from './indexacion.js'
import { PAGINAS, PAGINAS_PRERENDERIZADAS, cascaronConCabeza } from './metadatos.js'
import {
  PAGINAS_APARTE,
  cabecerasDeSeguridad,
  cacheDeLaRuta,
  huellasDeScriptsEnLinea,
  origenDeLaApi,
  origenesDePosthog,
  politicaDeContenido,
  politicaDePaginaAparte,
} from './cabeceras.js'

function leerIndex(raiz) {
  try {
    return readFileSync(join(raiz, 'index.html'), 'utf8')
  } catch {
    return ''
  }
}

/** El script de la aplicación (`/assets/index-<huella>.js`) que pide un HTML. */
function entradaDeLaAplicacion(html) {
  return /<script type="module"[^>]*\ssrc="([^"]+)"/.exec(html)?.[1] ?? null
}

/**
 * La página prerenderizada de una ruta, si existe y es del mismo build que
 * dist. Una de otro build pediría assets que ya no están (alguien corrió
 * `vite build` a secas y quedó la carpeta vieja): en ese caso se usa el
 * cascarón con su cabeza, como si no hubiera prerenderizado.
 */
function leerPrerenderizada(carpeta, ruta, index) {
  if (!carpeta || !Object.hasOwn(PAGINAS_PRERENDERIZADAS, ruta)) return null
  let html
  try {
    html = readFileSync(join(carpeta, PAGINAS_PRERENDERIZADAS[ruta]), 'utf8')
  } catch {
    return null
  }
  const entrada = entradaDeLaAplicacion(index)
  if (entrada === null || entradaDeLaAplicacion(html) !== entrada) {
    console.warn(`prerender/${PAGINAS_PRERENDERIZADAS[ruta]} es de otro build: ${ruta} sale sin prerenderizar`)
    return null
  }
  return html
}

/**
 * `raiz` es la carpeta compilada, terminada en `/`. `apiUrl` es `VITE_API_URL`.
 * `posthog` es `{ clave, host }`, de `VITE_POSTHOG_KEY` y `VITE_POSTHOG_HOST`.
 * `turnstile` dice si hay clave del captcha (`VITE_TURNSTILE_SITE_KEY`).
 * `prerender` es la carpeta con las páginas prerenderizadas
 * (`scripts/prerender.mjs`), fuera de dist; sin ella, las páginas públicas
 * salen con el cascarón y su cabeza.
 *
 * La política se arma UNA vez, al arrancar: la API y PostHog salen de las
 * mismas variables con que se compiló el front, y las huellas de los scripts
 * en línea, del index.html que de verdad se va a servir.
 */
export function crearServidor({ raiz, apiUrl, posthog, prerender = null, turnstile = false }) {
  const index = leerIndex(raiz)
  const comun = { origenApi: origenDeLaApi(apiUrl), posthog: origenesDePosthog(posthog), turnstile }
  const cabeceras = cabecerasDeSeguridad(politicaDeContenido({ ...comun, huellas: huellasDeScriptsEnLinea(index) }))

  // Las páginas aparte (ver cabeceras.js) llevan su propia política, armada
  // también una vez al arrancar con el archivo que de verdad se va a servir.
  const politicasAparte = new Map()
  for (const ruta of PAGINAS_APARTE) {
    try {
      politicasAparte.set(ruta, politicaDePaginaAparte(readFileSync(join(raiz, ruta), 'utf8'), comun))
    } catch {
      // Sin el archivo no hay nada que servir: esa dirección da 404.
    }
  }

  /**
   * LAS PÁGINAS PÚBLICAS CON SU CABEZA, leídas o armadas una vez al arrancar.
   *
   * La portada, los términos y la privacidad salen prerenderizadas: con la
   * cabeza y con el texto ya dibujado (`scripts/prerender.mjs`). /boleta, o
   * cualquiera de ellas si falta su archivo, sale con el mismo index.html y
   * `<title>HiGestio</title>` cambiado por el título, la descripción, el
   * canonical y la tarjeta para compartir.
   *
   * Solo para higestio.com y la ruta exacta. El mostrador, los subdominios y
   * cualquier otra pantalla reciben el cascarón de siempre, que dice
   * "HiGestio" y nada más. La política de contenido se sigue armando con
   * dist/index.html: las prerenderizadas salen de él y traen sus mismos
   * scripts en línea.
   */
  const paginasConCabeza = new Map()
  for (const ruta of Object.keys(PAGINAS)) {
    const html = leerPrerenderizada(prerender, ruta, index) ?? cascaronConCabeza(index, ruta)
    if (html !== null) paginasConCabeza.set(ruta, html)
  }

  // `raiz` llega terminada en `/`, pero en Windows `join` devuelve la ruta con
  // `\`: sin normalizarla también, ningún archivo empezaría con ella y todo
  // daría 404.
  const base = normalize(raiz)

  function esArchivoQueExiste(ruta) {
    const destino = normalize(join(raiz, ruta))
    // Fuera de dist no se sirve nada, pase lo que pase con la ruta.
    if (!destino.startsWith(base)) return false
    // Ni lo que empieza con punto aunque esté en dist (como el manifest de
    // Vite en `.vite/`): un 200 ahí deja al sitio en las listas de los que
    // contestan esas rutas (ver rutas-publicas.js).
    if (ruta.split('/').some((tramo) => tramo.startsWith('.'))) return false
    try {
      return statSync(destino).isFile()
    } catch {
      return false
    }
  }

  function noEncontrado(res) {
    res.statusCode = 404
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.setHeader('cache-control', 'no-cache')
    res.end('No encontrado\n')
  }

  return createServer(async (peticion, respuesta) => {
    for (const [nombre, valor] of Object.entries(cabeceras)) respuesta.setHeader(nombre, valor)

    let ruta
    try {
      ruta = decodeURIComponent(new URL(peticion.url ?? '/', 'http://interno').pathname)
    } catch {
      noEncontrado(respuesta)
      return
    }

    const host = normalizarHost(peticion.headers.host)
    const existe = esArchivoQueExiste(ruta)
    const regla = reglaDeIndexacion({ host, ruta, url: peticion.url ?? '/', esArchivo: existe })
    if (regla.redirigir) {
      respuesta.statusCode = 301
      respuesta.setHeader('location', regla.redirigir)
      respuesta.setHeader('cache-control', 'public, max-age=3600')
      respuesta.end()
      return
    }
    if (regla.robots) respuesta.setHeader('x-robots-tag', regla.robots)

    if (!existe && !esRutaDeLaApp(ruta)) {
      noEncontrado(respuesta)
      return
    }

    const conCabeza = host === HOST_CANONICO ? paginasConCabeza.get(ruta) : undefined
    if (conCabeza !== undefined) {
      respuesta.statusCode = 200
      respuesta.setHeader('content-type', 'text/html; charset=utf-8')
      respuesta.setHeader('cache-control', 'no-cache')
      respuesta.setHeader('content-length', Buffer.byteLength(conCabeza))
      respuesta.end(conCabeza)
      return
    }

    const cache = cacheDeLaRuta(ruta, existe)
    if (cache !== null) respuesta.setHeader('cache-control', cache)

    // La página aparte sale tal cual, con su política y con su `.html`: el
    // `cleanUrls` de serve-handler la mandaría a la ruta sin extensión, que en
    // desarrollo (Vite) no existe.
    const aparte = existe ? politicasAparte.get(ruta) : undefined
    if (aparte !== undefined) {
      respuesta.setHeader('Content-Security-Policy', aparte)
      await handler(peticion, respuesta, { public: raiz, directoryListing: false, cleanUrls: false })
      return
    }

    await handler(peticion, respuesta, {
      public: raiz,
      directoryListing: false,
      rewrites: [{ source: '**', destination: '/index.html' }],
    })
  })
}
