/**
 * QUÉ PUEDE GUARDAR GOOGLE, Y QUÉ NO.
 *
 * Hasta octubre de 2026 cualquier dirección que llegaba a este servidor
 * contestaba la página con un 200 y sin ninguna indicación: www, app, la
 * dirección de Railway y cualquier subdominio inventado eran copias del sitio,
 * y un subdominio de cliente que Google encontrara por un enlace compartido
 * podía quedar en los resultados con el nombre real del negocio en el ingreso.
 *
 * La regla es una lista blanca, a propósito: solo `higestio.com` se indexa, y
 * ahí solo las páginas públicas que existen para eso. Todo lo demás lleva
 * `noindex` por cabecera, que es lo que sirve en una aplicación de una sola
 * página: no hay que copiar acá la lista de pantallas, y lo que no existe (el
 * "404 blando" de una SPA) queda fuera solo.
 *
 * Va por cabecera y NO por `Disallow` en robots.txt: para leer un `noindex`
 * Google tiene que poder pedir la página. Una dirección bloqueada en robots.txt
 * igual puede salir en los resultados si alguien la enlaza.
 * https://developers.google.com/search/docs/crawling-indexing/block-indexing
 *
 * Funciones puras, para probarlas sin levantar el servidor
 * (ver `indexacion.test.js`).
 */

import { PAGINAS } from './metadatos.js'

/** El único host que se indexa. `www` redirige acá. */
export const HOST_CANONICO = 'higestio.com'

/** Las rutas EXACTAS de higestio.com que pueden salir en Google: las de la tabla de metadatos.js. */
export const RUTAS_INDEXABLES = new Set(Object.keys(PAGINAS))

/**
 * LAS DIRECCIONES QUE SE MUDARON, con un 301 a la nueva: Google pasa a la
 * nueva lo que ya sabía de la vieja, y los enlaces que andan dando vueltas
 * (WhatsApp, el sistema del restaurant) siguen llegando.
 * - /restaurantes pasó a /sistema-para-restaurantes el 24-11-2026, para que
 *   se lea como los demás rubros y lleve lo que se busca.
 */
export const DIRECCIONES_QUE_SE_MUDARON = Object.freeze({
  '/restaurantes': '/sistema-para-restaurantes',
})

/**
 * El host de la cabecera `Host`, en minúsculas, sin puerto y sin el punto
 * final que algunos clientes agregan (`higestio.com.` es el mismo dominio).
 */
export function normalizarHost(cabecera) {
  if (typeof cabecera !== 'string') return ''
  let host = cabecera.trim().toLowerCase()
  if (host.startsWith('[')) {
    // IPv6: `[::1]:4173`. El puerto va después del corchete.
    const cierre = host.indexOf(']')
    host = cierre === -1 ? host : host.slice(0, cierre + 1)
  } else {
    host = host.split(':')[0]
  }
  return host.replace(/\.+$/, '')
}

/**
 * Lo que hay que hacer con una respuesta, según quién la pide y a dónde.
 *
 * - `host`: ya normalizado (`normalizarHost`).
 * - `ruta`: el pathname ya decodificado, sin la consulta.
 * - `url`: `peticion.url` tal cual llegó, con la consulta.
 * - `esArchivo`: la ruta es un archivo que existe en dist (una imagen,
 *   robots.txt, sitemap.xml, lo de /assets).
 *
 * Devuelve `{ redirigir }` (un 301 a esa dirección), `{ robots }` (el valor de
 * `X-Robots-Tag`) o `{}` (nada que agregar). El orden importa.
 */
export function reglaDeIndexacion({ host, ruta, url, esArchivo }) {
  // a. www es una copia del sitio: se manda al original, con su ruta y su
  //    consulta. Solo lo que empieza con "/" se copia: cualquier otra forma de
  //    pedir (`GET http://otro/`) va a la portada.
  if (host === `www.${HOST_CANONICO}`) {
    const destino = typeof url === 'string' && url.startsWith('/') ? url : '/'
    return { redirigir: `https://${HOST_CANONICO}${destino}` }
  }
  // b. Cualquier otro host no se indexa, ni sus archivos: los subdominios de
  //    los negocios, app.higestio.com, la dirección de Railway, localhost.
  //    `app` y Railway no se redirigen porque la sesión vive en el
  //    localStorage de cada dirección, y redirigir la botaría.
  if (host !== HOST_CANONICO) return { robots: 'noindex, nofollow' }
  // b2. Una dirección que se mudó: a la nueva, con su consulta.
  if (Object.hasOwn(DIRECCIONES_QUE_SE_MUDARON, ruta)) {
    const consulta = typeof url === 'string' && url.includes('?') ? url.slice(url.indexOf('?')) : ''
    return { redirigir: `https://${HOST_CANONICO}${DIRECCIONES_QUE_SE_MUDARON[ruta]}${consulta}` }
  }
  // c. La boleta de un comprador: emisor, RUT, detalle y montos reales. Ni se
  //    indexa, ni se siguen sus enlaces, ni se guarda copia.
  if (ruta.startsWith('/boleta/')) return { robots: 'noindex, nofollow, noarchive' }
  // d. Los archivos de dist no llevan nada: el logo, las fotos de la vitrina,
  //    robots.txt y el sitemap pueden leerse.
  if (esArchivo) return {}
  // e. Lo que no está en la lista: el ingreso, el registro, las pantallas del
  //    sistema, lo que no existe, y las variantes de una ruta buena
  //    (`/Terminos`, `/terminos/`), que serían copias.
  if (!RUTAS_INDEXABLES.has(ruta)) return { robots: 'noindex' }
  // f. Una página pública de higestio.com.
  return {}
}
