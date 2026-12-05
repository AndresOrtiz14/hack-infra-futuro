import { useSyncExternalStore } from 'react'
import { cajaInstaladaApi } from '../../api/caja-instalada'
import { tokens } from '../../api/client'
import { almacenEnElComputador } from './base-local'
import { dispositivoDeLaCaja, uuidNuevo } from './dispositivo'
import type { BloqueDeLaCaja, DondeEstaLaCaja } from './folios-propios'
import { ReservaDeFolios, turnoDelNavegador, type ClaveDelPedido, type FotoDeLosFolios } from './reserva-de-folios'

/**
 * LOS FOLIOS DE ESTE COMPUTADOR, ya conectados (30-10-2026): a la base del
 * computador, al servidor, al turno entre pestañas y a la pantalla.
 *
 * Se revisan al abrir la caja, al abrir el turno, cada vez que vuelve internet
 * y después de subir ventas de la cola (el servidor recién ahí sabe qué
 * folios se usaron). Solo si el negocio emite: si no, no hay folios que
 * apartar y el servidor diría que no.
 */

const canal: BroadcastChannel | null = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('gestio.caja-instalada.folios')

const PEDIDO = 'gestio.caja-instalada.pedido-de-folios:'

/** La clave del pedido que no se supo si llegó, por negocio y caja: sobrevive a recargar. */
const claveDelPedido: ClaveDelPedido = {
  leer: (d) => {
    try {
      return localStorage.getItem(`${PEDIDO}${d.negocio}|${d.dispositivoId}`)
    } catch {
      return null
    }
  },
  guardar: (d, clave) => {
    try {
      const k = `${PEDIDO}${d.negocio}|${d.dispositivoId}`
      if (clave === null) localStorage.removeItem(k)
      else localStorage.setItem(k, clave)
    } catch {
      // Sin almacenamiento el reintento lleva otra clave: en el peor caso se aparta un bloque de más.
    }
  },
}

function dondeEstaLaCaja(): DondeEstaLaCaja | null {
  const negocio = tokens.tenant
  const dispositivoId = dispositivoDeLaCaja(negocio)
  return negocio && dispositivoId ? { negocio, dispositivoId } : null
}

export const foliosDeLaCaja = new ReservaDeFolios({
  almacen: almacenEnElComputador<BloqueDeLaCaja>('folios-de-la-caja'),
  pedidos: {
    listar: (dispositivoId) => cajaInstaladaApi.foliosDeLaCaja(dispositivoId),
    apartar: (pedido) => cajaInstaladaApi.apartarFolios(pedido),
  },
  turno: turnoDelNavegador('gestio.caja-instalada.folios'),
  donde: dondeEstaLaCaja,
  claveDelPedido,
  nuevaClave: uuidNuevo,
  alCambiar: () => canal?.postMessage('cambio'),
})

if (canal) canal.onmessage = () => void foliosDeLaCaja.cargar()

let cargados: Promise<void> | null = null

/** Lee los folios guardados (una vez por pestaña). */
export function cargarLosFolios(): Promise<void> {
  return (cargados ??= foliosDeLaCaja.cargar().catch(() => undefined))
}

/** Si el negocio emite boletas: lo dice la sesión. Lo pone el marco de la caja. */
let emite: () => boolean = () => false

/** Con internet y si el negocio emite: junta lo del servidor y aparta más si quedan pocos. */
export async function revisarLosFolios(): Promise<void> {
  await cargarLosFolios()
  if (!emite()) return
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  // Ningún error de acá llega al cajero: sin folios propios la caja sigue con el comprobante provisorio.
  await foliosDeLaCaja.revisar().catch(() => undefined)
}

/**
 * LA REVISIÓN AUTOMÁTICA, mientras la caja esté en pantalla. La monta el
 * marco; devuelve con qué apagarla.
 */
export function iniciarLosFolios(emiteConSii: () => boolean): () => void {
  emite = emiteConSii
  const revisar = () => void revisarLosFolios()
  revisar()
  window.addEventListener('online', revisar)
  return () => window.removeEventListener('online', revisar)
}

/** Los folios, para la pantalla: se vuelve a dibujar cuando cambian. */
export function useFoliosDeLaCaja(): FotoDeLosFolios {
  return useSyncExternalStore(
    (escucha) => foliosDeLaCaja.suscribir(escucha),
    () => foliosDeLaCaja.foto(),
    () => foliosDeLaCaja.foto(),
  )
}
