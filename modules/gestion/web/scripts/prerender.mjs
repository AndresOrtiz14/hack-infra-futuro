/**
 * EL PRERENDERIZADO: la vitrina, los términos y la privacidad, dibujados en el
 * build para que se lean sin ejecutar JavaScript.
 *
 * Hasta octubre de 2026 higestio.com le entregaba a Google, a WhatsApp y a los
 * buscadores de IA un `<div id="root"></div>` vacío: lo que la página dice
 * aparecía recién después de bajar y correr la aplicación, y varios de ellos
 * no la corren. Ahora el HTML ya trae el texto, y en el navegador React lo
 * hidrata (lo adopta sin volver a dibujarlo, ver `src/main.tsx`).
 *
 * Corre al final de `npm run build`, después de `vite build` (que deja dist y
 * su manifest) y de `vite build --ssr src/entrada-prerender.tsx` (que deja en
 * dist-ssr la función que dibuja cada página). Escribe `prerender/*.html`
 * FUERA de dist, para que nadie los pida directo: el servidor los contesta solo
 * en higestio.com y en la ruta exacta (ver `servidor/servidor.js`).
 *
 * Si algo no calza, tira un error y el build falla: mejor un build rojo en el
 * CI que una portada a medio armar en producción.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { huellasDeScriptsEnLinea } from '../servidor/cabeceras.js'
import {
  PAGINAS,
  PAGINAS_PRERENDERIZADAS,
  TITULO_DEL_CASCARON_HTML,
  cascaronConCabeza,
  jsonLdDeLaPortada,
  scriptJsonLd,
} from '../servidor/metadatos.js'

const RAIZ = new URL('../', import.meta.url)
const DIST = new URL('dist/', RAIZ)
const SALIDA = new URL('prerender/', RAIZ)

/** Qué módulo de src es cada página, para buscar su trozo en el manifest. */
const MODULO_FIJO = {
  '/': 'src/pages/Landing.tsx',
  '/terminos': 'src/pages/Terminos.tsx',
  '/privacidad': 'src/pages/Privacidad.tsx',
  '/empresas': 'src/pages/Empresas.tsx',
  '/sistema-para-restaurantes': 'src/pages/Restaurantes.tsx',
  '/descargar': 'src/pages/Descargar.tsx',
  '/rubros': 'src/pages/PaginasDeLaVitrina.tsx',
  '/producto': 'src/pages/PaginasDeLaVitrina.tsx',
  '/precios': 'src/pages/PaginasDeLaVitrina.tsx',
  '/guias': 'src/pages/PaginasDeLaVitrina.tsx',
  '/herramientas': 'src/pages/PaginasDeLaVitrina.tsx',
  '/convenios': 'src/pages/PaginasDeLaVitrina.tsx',
  '/quienes-somos': 'src/pages/PaginasDeLaVitrina.tsx',
}
/** Las páginas de contenido (24-11-2026): un trozo por grupo. */
const MODULO_DEL_GRUPO = {
  rubros: 'src/pages/PaginasDeRubro.tsx',
  funciones: 'src/pages/PaginasDeFuncion.tsx',
  guias: 'src/pages/PaginasDeGuia.tsx',
  herramientas: 'src/pages/PaginasDeHerramienta.tsx',
}
const MODULO_DE_LA_PAGINA = Object.fromEntries(
  Object.keys(PAGINAS_PRERENDERIZADAS).map((ruta) => [ruta, MODULO_FIJO[ruta] ?? MODULO_DEL_GRUPO[PAGINAS[ruta]?.grupo]]),
)

/** La clase que cada página le pone a `<html>` al montarse: todas las de la vitrina ponen la misma. */
const CLASE_DE_LA_PAGINA = 'vitrina'

function fallar(mensaje) {
  throw new Error(`prerender: ${mensaje}`)
}

/** Cambia `buscado` por `nuevo` exactamente una vez, o falla. */
function reemplazarUnaVez(html, buscado, nuevo, que) {
  const partes = html.split(buscado)
  if (partes.length !== 2) fallar(`se esperaba ${que} una vez en dist/index.html y aparece ${partes.length - 1}`)
  return partes[0] + nuevo + partes[1]
}

/**
 * Los archivos que el trozo de una página necesita, con los que importa, sin
 * los que index.html ya pide. Van como `modulepreload`: así el navegador los
 * baja junto con la entrada y la hidratación no espera una vuelta más.
 */
function trozosDeLaPagina(manifest, modulo, yaPedidos) {
  if (manifest[modulo] === undefined) fallar(`el manifest no tiene ${modulo}`)
  const archivos = []
  const css = []
  const vistos = new Set()
  const recorrer = (clave) => {
    if (vistos.has(clave)) return
    vistos.add(clave)
    const trozo = manifest[clave]
    if (trozo === undefined) fallar(`el manifest no tiene ${clave}`)
    if (!yaPedidos.has(`/${trozo.file}`)) archivos.push(`/${trozo.file}`)
    for (const hoja of trozo.css ?? []) if (!yaPedidos.has(`/${hoja}`)) css.push(`/${hoja}`)
    for (const importado of trozo.imports ?? []) recorrer(importado)
  }
  recorrer(modulo)
  return { archivos, css }
}

/**
 * Lo que React escribe ANTES del contenido: los `<link rel="preload">` de las
 * imágenes que no son diferidas. Se suben a `<head>`, donde el navegador las
 * encuentra antes, y dentro de `#root` queda solo el `Suspense`.
 */
function separarRecursos(html, ruta) {
  const partes = /^((?:<link\b[^>]*>)*)(<!--\$-->[\s\S]*<!--\/\$-->)$/.exec(html)
  if (partes === null) {
    fallar(`${ruta} no salió envuelto en el Suspense de PaginaPublica: no calzaría al hidratar`)
  }
  return { recursos: partes[1].replace(/(<link\b[^>]*>)/g, '\n    $1'), contenido: partes[2] }
}

export function armarPagina({ index, manifest, render, datos, ruta }) {
  const yaPedidos = new Set([...index.matchAll(/(?:src|href)="([^"]+)"/g)].map(([, ruta]) => ruta))
  const { archivos, css } = trozosDeLaPagina(manifest, MODULO_DE_LA_PAGINA[ruta], yaPedidos)
  const { recursos, contenido } = separarRecursos(render(ruta), ruta)

  let html = cascaronConCabeza(index, ruta)
  if (html === null) fallar(`dist/index.html no trae ${TITULO_DEL_CASCARON_HTML}`)

  // Los datos estructurados, solo en la portada. Entre `email_off` para que
  // Cloudflare, si tiene prendida la protección de correos, no cambie la
  // dirección dentro del JSON por "[email protected]".
  const jsonLd = ruta === '/' ? `\n    <!--email_off-->${scriptJsonLd(jsonLdDeLaPortada(datos))}<!--/email_off-->` : ''
  const precargas = [
    ...css.map((hoja) => `\n    <link rel="stylesheet" crossorigin href="${hoja}">`),
    ...archivos.map((archivo) => `\n    <link rel="modulepreload" crossorigin href="${archivo}">`),
  ].join('')
  html = reemplazarUnaVez(html, '\n  </head>', `${jsonLd}${precargas}${recursos}\n  </head>`, '</head>')

  // El contenido, con la ruta que se dibujó (la mira `main.tsx` para decidir si
  // hidrata). También entre `email_off`: si Cloudflare cambiara el correo del
  // pie, el HTML ya no sería el que React espera y la página se volvería a
  // dibujar. Los comentarios no estorban al hidratar: React los salta.
  html = reemplazarUnaVez(
    html,
    '<div id="root"></div>',
    `<div id="root" data-prerender="${ruta}"><!--email_off-->${contenido}<!--/email_off--></div>`,
    '<div id="root"></div>',
  )

  // La clase que la página pone al montarse: sin ella la vitrina queda cortada
  // al alto de la ventana hasta que arranca el JavaScript.
  html = reemplazarUnaVez(html, '<html lang="es-CL">', `<html lang="es-CL" class="${CLASE_DE_LA_PAGINA}">`, '<html lang="es-CL">')

  // La política de contenido se arma con las huellas de dist/index.html: los
  // scripts en línea de esta página tienen que ser exactamente esos.
  const huellasDelIndex = huellasDeScriptsEnLinea(index).join(' ')
  const huellasDeLaPagina = huellasDeScriptsEnLinea(html.replace(jsonLd, '')).join(' ')
  if (huellasDelIndex !== huellasDeLaPagina) fallar(`${ruta} tiene scripts en línea distintos a los de dist/index.html`)

  return html
}

async function main() {
  const index = readFileSync(new URL('index.html', DIST), 'utf8')
  const manifest = JSON.parse(readFileSync(new URL('.vite/manifest.json', DIST), 'utf8'))
  const entrada = await import(new URL('dist-ssr/entrada-prerender.js', RAIZ).href)
  const datos = { planes: entrada.PLANES_DE_LA_VITRINA, proveedor: entrada.PROVEEDOR, correo: entrada.CORREO_DE_SOPORTE }

  const rutas = Object.keys(PAGINAS_PRERENDERIZADAS)
  if (rutas.join() !== entrada.RUTAS_PRERENDERIZADAS.join()) {
    fallar(`las rutas de metadatos.js (${rutas}) y de entrada-prerender.tsx (${entrada.RUTAS_PRERENDERIZADAS}) no son las mismas`)
  }

  rmSync(SALIDA, { recursive: true, force: true })
  mkdirSync(SALIDA, { recursive: true })
  for (const ruta of rutas) {
    const html = armarPagina({ index, manifest, render: entrada.render, datos, ruta })
    writeFileSync(new URL(PAGINAS_PRERENDERIZADAS[ruta], SALIDA), html)
    console.log(`prerender: ${ruta} -> prerender/${PAGINAS_PRERENDERIZADAS[ruta]} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`)
  }

  // El manifest ya se usó. Dentro de dist se podría pedir como
  // /.vite/manifest.json, y lo que empieza con punto no se sirve (ver
  // `servidor/rutas-publicas.js`).
  rmSync(new URL('.vite/', DIST), { recursive: true, force: true })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main()
