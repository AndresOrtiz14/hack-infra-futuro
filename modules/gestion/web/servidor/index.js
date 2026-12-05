/**
 * Sirve dist en produccion. El servidor y sus reglas viven en servidor.js;
 * acá solo se le dice dónde está dist y en qué puerto escuchar.
 */
import { fileURLToPath } from 'node:url'
import { crearServidor } from './servidor.js'

const RAIZ = fileURLToPath(new URL('../dist/', import.meta.url))
// Las páginas prerenderizadas, fuera de dist para que no se pidan directo.
const PRERENDER = fileURLToPath(new URL('../prerender/', import.meta.url))
const PUERTO = Number(process.env.PORT) || 4173

crearServidor({
  raiz: RAIZ,
  prerender: PRERENDER,
  apiUrl: process.env.VITE_API_URL,
  posthog: { clave: process.env.VITE_POSTHOG_KEY, host: process.env.VITE_POSTHOG_HOST },
  // El captcha del registro: con clave del sitio, la política deja pasar a Turnstile.
  turnstile: (process.env.VITE_TURNSTILE_SITE_KEY ?? '').trim() !== '',
}).listen(PUERTO, () => {
  console.log(`Sirviendo dist en el puerto ${PUERTO}`)
})
