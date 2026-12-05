import { useSyncExternalStore } from 'react'
import { cajaInstaladaApi } from '../../api/caja-instalada'
import { tokens } from '../../api/client'
import { hora } from '../../lib/format'
import { toast } from '../../lib/toast'
import { almacenEnElComputador } from './base-local'
import { candadoDelNavegador } from './candado'
import { revisarLosFolios } from './folios-de-la-caja'
import { ColaDeVentas, ventasEnPalabras, type FotoDeLaCola, type VentaPorSubir } from './cola'

/**
 * LA COLA DE ESTE COMPUTADOR, ya conectada (30-10-2026): a la base del
 * computador, al servidor, al candado entre pestañas y a la pantalla.
 *
 * Sube sola: al abrir la caja, al volver la conexión (el evento `online`) y
 * cada medio minuto mientras quede algo, por si el navegador cree que hay red
 * y el servidor no contesta, o el evento no llegó.
 */

/** Cada cuánto se vuelve a probar mientras quede algo por subir. */
export const REINTENTO_CADA_MS = 30_000

const canal: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('gestio.caja-instalada.cola')

export const colaDeVentas = new ColaDeVentas(
  almacenEnElComputador<VentaPorSubir>('ventas-por-subir'),
  (venta, sucursal) => cajaInstaladaApi.registrarVenta(venta, sucursal),
  {
    candado: candadoDelNavegador(),
    negocio: () => tokens.tenant,
    // La otra pestaña vuelve a leer la base: así las dos dicen lo mismo.
    alCambiar: () => canal?.postMessage('cambio'),
  },
)

if (canal) canal.onmessage = () => void colaDeVentas.cargar()

let cargada: Promise<void> | null = null

/** Lee la cola guardada (una vez por pestaña). */
export function cargarLaCola(): Promise<void> {
  return (cargada ??= colaDeVentas.cargar().catch(() => undefined))
}

/** Sube lo que espera y dice en una línea qué pasó. Sin red ni lo intenta. */
export async function subirLaCola(): Promise<void> {
  // La cola se lee aunque no haya red: tras recargar sin internet, el
  // Historial y la cabecera tienen que seguir mostrando las que esperan, y la
  // caja tiene que saber qué ventas (y qué folios) ya estaban guardadas.
  await cargarLaCola()
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  if (colaDeVentas.foto().porSubir === 0) return
  const r = await colaDeVentas.subir()
  if (r.subidas.length === 1) {
    toast(`Subió la venta de las ${hora(r.subidas[0].venta.venta.hechaEn)} hecha sin internet.`)
  } else if (r.subidas.length > 1) {
    toast(`Subieron las ${ventasEnPalabras(r.subidas.length)} hechas sin internet.`)
  }
  // Recién ahora el servidor sabe qué folios propios se usaron: se le pregunta y, si quedan pocos, se apartan más.
  if (r.subidas.length > 0) void revisarLosFolios()
  if (r.conProblema.length > 0) {
    toast(
      `${r.conProblema.length === 1 ? 'Una venta hecha sin internet no' : `${ventasEnPalabras(r.conProblema.length)} hechas sin internet no`} pudo subir. Revísala en el Historial.`,
      'error',
    )
  }
}

/**
 * LA SUBIDA AUTOMÁTICA, mientras la caja esté abierta en pantalla. La monta el
 * marco de la caja; devuelve con qué apagarla.
 */
export function iniciarLaSubida(): () => void {
  const subir = () => void subirLaCola().catch(() => undefined)
  subir()
  window.addEventListener('online', subir)
  const reloj = window.setInterval(() => {
    if (colaDeVentas.foto().porSubir > 0) subir()
  }, REINTENTO_CADA_MS)
  return () => {
    window.removeEventListener('online', subir)
    window.clearInterval(reloj)
  }
}

/** La cola, para la pantalla: se vuelve a dibujar cuando cambia. */
export function useColaDeVentas(): FotoDeLaCola {
  return useSyncExternalStore(
    (escucha) => colaDeVentas.suscribir(escucha),
    () => colaDeVentas.foto(),
    () => colaDeVentas.foto(),
  )
}
