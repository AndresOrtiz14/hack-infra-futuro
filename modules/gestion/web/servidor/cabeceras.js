/**
 * LAS CABECERAS DE SEGURIDAD DE LA PÁGINA.
 *
 * Hasta el 3 de octubre de 2026 higestio.com salía sin ninguna: el navegador
 * hacía lo que quisiera con lo que le llegaba. Estas cabeceras le dicen qué
 * puede cargar la página, que no se la puede meter dentro de otra (así nadie
 * dibuja un botón falso encima de la caja), que hable siempre por https y que
 * no le cuente a otros sitios de qué pantalla viene.
 *
 * La pieza que más pesa es la política de contenido (CSP): si alguien
 * consiguiera meter un script en la página, por ejemplo escondido en el nombre
 * de un producto, el navegador se niega a correrlo porque no viene de un
 * lugar de la lista. Por eso la lista es corta y cada origen dice por qué está.
 *
 * Funciones puras a propósito, para poder probarlas sin levantar el servidor
 * (ver `cabeceras.test.js`).
 */
import { createHash } from 'node:crypto'

/** Donde vive la API cuando nadie dice otra cosa. */
export const API_POR_DEFECTO = 'https://api.higestio.com'

/**
 * El origen de la API, sacado de `VITE_API_URL` (el mismo valor con que se
 * compiló el front). Si viene vacío, relativo (`/api`, la API en el mismo
 * dominio) o mal escrito, vale el de producción.
 */
export function origenDeLaApi(valor) {
  if (typeof valor !== 'string' || valor.trim() === '') return API_POR_DEFECTO
  try {
    const url = new URL(valor.trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return API_POR_DEFECTO
    return url.origin
  } catch {
    return API_POR_DEFECTO
  }
}

/**
 * Los `<script>` escritos dentro del HTML, convertidos a su huella sha256.
 *
 * El index.html compilado tiene uno: el que marca la página con `con-js` y
 * `con-sesion` antes del primer cuadro (ver index.html y `lib/prerender`). Si
 * mañana alguien agrega otro, el servidor saca su huella al arrancar y lo deja
 * pasar sin abrir la puerta a cualquier script en línea con `'unsafe-inline'`.
 *
 * Los bloques de datos (el `application/ld+json` de la portada prerenderizada)
 * no necesitan huella: no se ejecutan, y la política no los mira.
 */
export function huellasDeScriptsEnLinea(html) {
  const huellas = []
  const etiqueta = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  for (const [, atributos, contenido] of html.matchAll(etiqueta)) {
    if (/\bsrc\s*=/i.test(atributos)) continue
    if (contenido.length === 0) continue
    huellas.push(`'sha256-${createHash('sha256').update(contenido, 'utf8').digest('base64')}'`)
  }
  return huellas
}

/**
 * Lo de Google: el botón de "Entrar con Google" (Google Identity Services).
 * Su script dibuja el botón dentro de un iframe propio, carga una hoja de
 * estilos suya y le pregunta cosas a su servidor. Son las cuatro rutas que
 * pide su documentación, ni una más.
 */
const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client'
const GOOGLE_GSI = 'https://accounts.google.com/gsi/'
const GOOGLE_ESTILO = 'https://accounts.google.com/gsi/style'

/**
 * El contador de visitas de Cloudflare (Web Analytics). higestio.com pasa por
 * Cloudflare y él mismo inyecta su script en la página; sin estas dos rutas la
 * política lo bloquea y las visitas dejan de contarse. Son las que pide su
 * documentación: el script se baja de un lado y los datos van a otro.
 */
const CLOUDFLARE_SCRIPT = 'https://static.cloudflareinsights.com'
const CLOUDFLARE_DATOS = 'https://cloudflareinsights.com'

/**
 * EL CAPTCHA DE CLOUDFLARE (Turnstile) al crear un negocio (#141 de la lista
 * del 29-11). Su script se baja de este origen y dibuja la casilla dentro de un
 * iframe propio del mismo origen: son las dos directivas que pide su
 * documentación. Va solo si hay clave del sitio (`VITE_TURNSTILE_SITE_KEY`):
 * sin ella el registro no lo muestra y la política queda como estaba.
 */
export const TURNSTILE = 'https://challenges.cloudflare.com'

/**
 * LA MEDICIÓN DE USO (PostHog, en su nube de Estados Unidos). Ver `src/lib/analitica.ts`.
 *
 * Son dos orígenes: uno recibe los eventos y la grabación, y el otro entrega
 * la configuración del proyecto y los pedazos de la librería que se bajan
 * después (la grabadora, los clics muertos, los errores). En la nube de
 * PostHog el segundo es el primero con `-assets`; con un proxy propio, los dos
 * son el mismo. Sin clave no se mide, y la política queda como estaba.
 */
export const POSTHOG_POR_DEFECTO = 'https://us.i.posthog.com'

export function origenesDePosthog({ clave, host } = {}) {
  if (typeof clave !== 'string' || clave.trim() === '') return null
  let url
  try {
    url = new URL(typeof host === 'string' && host.trim() !== '' ? host.trim() : POSTHOG_POR_DEFECTO)
  } catch {
    url = new URL(POSTHOG_POR_DEFECTO)
  }
  if (url.protocol !== 'https:') url = new URL(POSTHOG_POR_DEFECTO)
  const nube = /^(us|eu)\.i\.posthog\.com$/.exec(url.hostname)
  return {
    datos: url.origin,
    archivos: nube ? `https://${nube[1]}-assets.i.posthog.com` : url.origin,
  }
}

/**
 * La política de contenido, armada con lo que la página usa de verdad.
 *
 * - script: lo nuestro, el script de Google, el contador de Cloudflare y, si
 *   se mide el uso, los archivos de PostHog; si hay captcha, el de Turnstile.
 *   Nada en línea ni `eval`.
 * - style: `'unsafe-inline'` se queda porque el botón de Google mete estilos
 *   en línea; un estilo no ejecuta nada.
 * - img: `data:` es el logo del negocio (se guarda como data URI) y la textura
 *   del CSS; `blob:` son el timbre del SII y la foto del voucher, que se bajan
 *   con la sesión y se muestran desde memoria.
 * - worker: la librería que lee y arma los Excel (fflate) descomprime en un
 *   worker armado desde un `blob:`.
 * - connect: la API, Google para el botón, Cloudflare para las visitas y, si
 *   se mide el uso, PostHog (los eventos y la configuración del proyecto).
 * - frame: el iframe del botón de Google y, si hay captcha, el de Turnstile.
 * - object, base, form-action, frame-ancestors: cerradas. Nadie embebe
 *   plugins, nadie cambia la base de las rutas, los formularios no salen a
 *   otro sitio y nadie mete esta página dentro de la suya.
 */
export function politicaDeContenido({ origenApi = API_POR_DEFECTO, huellas = [], posthog = null, turnstile = false, letras = [], conexiones = [] } = {}) {
  const scriptsDePosthog = posthog ? [posthog.archivos] : []
  const conexionesDePosthog = posthog ? [posthog.datos, posthog.archivos] : []
  const deTurnstile = turnstile ? [TURNSTILE] : []
  const directivas = [
    ["default-src", "'self'"],
    ['script-src', "'self'", GOOGLE_SCRIPT, CLOUDFLARE_SCRIPT, ...scriptsDePosthog, ...deTurnstile, ...huellas],
    ['style-src', "'self'", "'unsafe-inline'", GOOGLE_ESTILO],
    // Las letras salen de higestio.com desde el 03-11-2026 (ver `src/index.css`).
    ['font-src', "'self'", ...letras],
    ['img-src', "'self'", 'data:', 'blob:'],
    ['media-src', "'self'"],
    ['connect-src', "'self'", origenApi, GOOGLE_GSI, CLOUDFLARE_DATOS, ...conexionesDePosthog, ...conexiones],
    ['frame-src', GOOGLE_GSI, ...deTurnstile],
    ['worker-src', "'self'", 'blob:'],
    ['manifest-src', "'self'"],
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['form-action', "'self'"],
    ['frame-ancestors', "'none'"],
  ]
  return directivas.map((partes) => [...new Set(partes)].join(' ')).join('; ')
}

/**
 * LAS PÁGINAS APARTE: un HTML que se basta solo, con sus scripts, sus letras y
 * sus imágenes escritos adentro. Hoy es una: «Un día con HiGestio», la
 * animación del minimarket que abre el botón de la portada (la misma dirección
 * que `UN_DIA_CON_HIGESTIO` en `src/lib/landing.ts`). No es parte de la
 * aplicación: no usa la API, ni Google, ni la sesión.
 *
 * Su política es la de siempre con tres cosas más, y solo para ella: las
 * huellas de sus propios scripts en línea (no `'unsafe-inline'`), y `data:` en
 * las letras y en las conexiones, porque sus letras y sus texturas vienen
 * dentro del archivo y las texturas se leen con `fetch`. Un `data:` no sale
 * a ningún lado: es leer lo que ya está en la página. El resto del sitio
 * sigue sin ninguna de las tres. Si el archivo no está en dist, no se arma nada y la
 * dirección es un 404 como cualquier otra.
 */
export const PAGINAS_APARTE = ['/un-dia-con-higestio.html']

/** La política de una página aparte, a partir de su HTML. */
export function politicaDePaginaAparte(html, base = {}) {
  return politicaDeContenido({ ...base, huellas: huellasDeScriptsEnLinea(html), letras: ['data:'], conexiones: ['data:'] })
}

/**
 * Lo que el navegador puede usar del equipo. La página no usa cámara,
 * micrófono, ubicación ni ningún puerto: el lector de códigos de barra y la
 * balanza escriben como un teclado, y la foto del voucher se saca con el
 * selector de archivos del teléfono, que no pasa por acá. Copiar al
 * portapapeles sí se usa (los datos para entrar, el enlace del usuario).
 *
 * Si algún día se conecta una impresora o una balanza por USB o por puerto
 * serie desde el navegador, hay que abrir `usb` o `serial` acá.
 *
 * Solo van funciones que los navegadores conocen: una que no conocen (como
 * `browsing-topics`, que Brave sacó) deja un aviso en la consola de cada
 * pantalla sin proteger nada.
 */
export const PERMISOS_DEL_NAVEGADOR = [
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'hid=()',
  'bluetooth=()',
  'midi=()',
  'magnetometer=()',
  'gyroscope=()',
  'accelerometer=()',
  'display-capture=()',
  'clipboard-write=(self)',
].join(', ')

/** Las cabeceras que lleva TODA respuesta, también un 404. */
export function cabecerasDeSeguridad(csp) {
  return {
    'Content-Security-Policy': csp,
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': PERMISOS_DEL_NAVEGADOR,
    // El botón de Google abre una ventana y necesita poder avisarle a esta
    // cuando la persona eligió su cuenta; `same-origin` a secas la deja sorda.
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  }
}

/**
 * Cuánto puede guardar el navegador cada cosa.
 *
 * Lo de `/assets/` lleva la huella del contenido en el nombre
 * (`index-BFzcu5nU.js`): si cambia, cambia el nombre, así que se puede guardar
 * un año sin miedo. El index.html es al revés: es el que dice qué assets usar,
 * y uno guardado de ayer deja al cajero con la versión vieja después de un
 * despliegue. Se pregunta siempre (`no-cache` no es "no guardar", es "guardar
 * pero confirmar antes de usar").
 *
 * `existe` dice si la ruta pedida es un archivo de dist. Un `/assets/` que no
 * existe es un 404, y un 404 no se guarda un año.
 */
export function cacheDeLaRuta(ruta, existe) {
  if (existe && ruta.startsWith('/assets/')) return 'public, max-age=31536000, immutable'
  // Una página aparte tampoco lleva huella en el nombre: se confirma siempre,
  // para que un cambio en la animación se vea al tiro.
  if (!existe || ruta === '/' || ruta === '/index.html' || PAGINAS_APARTE.includes(ruta)) return 'no-cache'
  if (ruta === '/robots.txt' || ruta === '/sitemap.xml') return 'public, max-age=3600'
  if (CARPETAS_DE_UNA_SEMANA.some((carpeta) => ruta.startsWith(carpeta)) || ARCHIVOS_DE_UNA_SEMANA.has(ruta)) {
    return 'public, max-age=604800'
  }
  return null
}

/**
 * Las imágenes y los videos de `public/`: el logo, las fotos de la vitrina, los
 * videos del tutorial, los logos de las organizaciones. No llevan huella en el
 * nombre, así que no se guardan un año (un logo cambiado tardaría un año en
 * verse), pero tampoco hay que preguntarlos en cada visita: una semana. Hasta
 * el 03-11-2026 era un día, y el que volvía a la portada al día siguiente bajaba
 * de nuevo todas las fotos (Lighthouse lo marcaba). Si una foto cambia y tiene
 * que verse al tiro, va con otro nombre.
 *
 * robots.txt y el sitemap, una hora: los buscadores los piden seguido, y un
 * cambio tiene que llegar el mismo día.
 */
const CARPETAS_DE_UNA_SEMANA = ['/marca/', '/vitrina/', '/aprende/', '/organizaciones/']
const ARCHIVOS_DE_UNA_SEMANA = new Set(['/favicon.png', '/favicon-96.png'])
