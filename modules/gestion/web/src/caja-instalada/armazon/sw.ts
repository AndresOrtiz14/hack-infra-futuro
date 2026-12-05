import { crearTrabajador } from './trabajador'

/**
 * EL SERVICE WORKER DE LA CAJA INSTALADA (30-10-2026). Solo enchufa
 * `trabajador.ts` a los eventos del navegador: lo que decide está allá,
 * probado.
 *
 * Lo arma `vite.config.ts` como `/sw-caja.js`, fuera de `assets/` y sin hash
 * (el navegador lo busca siempre en la misma dirección), y al armarlo le pone
 * la lista del armazón, las letras y la versión en vez de las tres marcas de
 * abajo. Lo registra `registrar.ts` solo desde la caja y solo en lo
 * publicado: en desarrollo guardaría lo que se está cambiando.
 */

interface EventoExtendible extends Event {
  waitUntil(promesa: Promise<unknown>): void
}

interface EventoDeFetch extends EventoExtendible {
  readonly request: Request
  respondWith(respuesta: Promise<Response> | Response): void
}

declare const self: {
  readonly location: Location
  skipWaiting(): Promise<void>
  readonly clients: { claim(): Promise<void> }
  addEventListener(tipo: 'install' | 'activate', manejador: (evento: EventoExtendible) => void): void
  addEventListener(tipo: 'fetch', manejador: (evento: EventoDeFetch) => void): void
}

// Las reemplaza el armado (vite.config.ts, "el armazón de la caja").
const ARMAZON = '%%ARMAZON%%'
const LETRAS = '%%LETRAS%%'
const VERSION = '%%VERSION%%'

const trabajador = crearTrabajador({
  version: VERSION,
  armazon: JSON.parse(ARMAZON) as string[],
  hojasDeLetras: JSON.parse(LETRAS) as string[],
  origen: self.location.origin,
  caches,
  fetch: (pedido, init) => fetch(pedido, init),
})

self.addEventListener('install', (evento) => {
  // La versión nueva no espera a que se cierre la caja con la vieja.
  evento.waitUntil(trabajador.instalar().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (evento) => {
  evento.waitUntil(trabajador.activar().then(() => self.clients.claim()))
})

self.addEventListener('fetch', (evento) => {
  const respuesta = trabajador.responder(evento.request)
  if (respuesta) evento.respondWith(respuesta)
})
