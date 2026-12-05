import { useEffect, useSyncExternalStore } from 'react'
import { miPlanApi, type MiPlan } from '../api/plan'
import { alBloquearse, type CodigoDeBloqueo } from '../api/bloqueo-del-plan'

/**
 * EL PLAN DEL NEGOCIO, UNO SOLO PARA TODA LA PANTALLA.
 *
 * Lo leen tres lugares a la vez: el aviso de arriba (en todas las pantallas),
 * el mostrador (que no deja armar una venta que va a fallar) y la pestaña Plan.
 * Si cada uno lo pidiera por su lado, después de pagar uno diría "activo" y
 * otro seguiría diciendo "vencido". Acá se pide una vez y, cuando se vuelve a
 * pedir, cambia para todos.
 *
 * Se vuelve a pedir cuando el backend rechaza algo con 402 (el plan cambió
 * mientras la pantalla estaba abierta), al volver de la pasarela de pago, y
 * cada tanto mientras la pantalla está abierta (lo hace el aviso de arriba).
 *
 * Vive fuera de React a propósito (sin proveedor que envolver en `App.tsx`):
 * el que manda es el layout, que lo olvida al desmontarse, o sea al cerrar la
 * sesión, para que el negocio que entre después no vea el plan del anterior.
 */

export interface EstadoDeMiPlan {
  plan: MiPlan | null
  /**
   * Un 402 que llegó DESPUÉS de la última lectura del plan. Manda sobre el
   * plan leído, que puede ser de antes del corte, hasta que se lee de nuevo.
   */
  bloqueo: CodigoDeBloqueo | null
  /** Si la última lectura falló. El plan que ya había se conserva. */
  error: string | null
}

const INICIAL: EstadoDeMiPlan = { plan: null, bloqueo: null, error: null }

let estado: EstadoDeMiPlan = INICIAL
const oyentes = new Set<() => void>()
let enVuelo: Promise<void> | null = null
/** Otra lectura pedida mientras había una en vuelo: la que está puede ser vieja. */
let otraVez = false
/** Cambia al olvidar el plan: las respuestas de antes ya no son de este negocio. */
let generacion = 0
let bloqueosRecibidos = 0
let leidoEl = 0

function publicar(cambios: Partial<EstadoDeMiPlan>) {
  estado = { ...estado, ...cambios }
  for (const oyente of oyentes) oyente()
}

function pedir(): Promise<void> {
  const esta = generacion
  const bloqueosAlPedir = bloqueosRecibidos
  return miPlanApi
    .consultar()
    .then(
      (plan) => {
        if (esta !== generacion) return
        leidoEl = Date.now()
        // Un bloqueo que llegó mientras se leía sigue valiendo: esta lectura
        // pudo salir antes del corte.
        publicar({ plan, error: null, bloqueo: bloqueosRecibidos === bloqueosAlPedir ? null : estado.bloqueo })
      },
      (e: unknown) => {
        if (esta !== generacion) return
        publicar({ error: e instanceof Error ? e.message : 'No se pudo leer el plan' })
      },
    )
    .finally(() => {
      if (esta !== generacion) return
      enVuelo = null
      if (otraVez) {
        otraVez = false
        void recargarMiPlan()
      }
    })
}

/** Lee el plan de nuevo. Si ya hay una lectura en vuelo, se hace otra al terminar. */
export function recargarMiPlan(): Promise<void> {
  if (enVuelo) {
    otraVez = true
    return enVuelo
  }
  enVuelo = pedir()
  return enVuelo
}

/** Lee el plan solo si todavía no se leyó ni se está leyendo. */
export function asegurarMiPlan(): void {
  if (estado.plan === null && enVuelo === null) void recargarMiPlan()
}

/** Cuándo se leyó por última vez (0 si nunca), para no pedirlo de más. */
export function miPlanLeidoEl(): number {
  return leidoEl
}

/** Olvida el plan: al cerrar la sesión, para que el próximo negocio no vea este. */
export function olvidarMiPlan(): void {
  generacion++
  enVuelo = null
  otraVez = false
  leidoEl = 0
  publicar(INICIAL)
}

alBloquearse((codigo) => {
  bloqueosRecibidos++
  publicar({ bloqueo: codigo })
  void recargarMiPlan()
})

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente)
  return () => {
    oyentes.delete(oyente)
  }
}

const leer = () => estado

/** El plan del negocio para una pantalla. Lo pide si nadie lo pidió todavía. */
export function useMiPlan(): EstadoDeMiPlan {
  const actual = useSyncExternalStore(suscribir, leer, leer)
  useEffect(() => asegurarMiPlan(), [])
  return actual
}

/**
 * ¿Se puede armar una venta? Mientras el plan no se sabe (cargando, o la
 * consulta falló) la respuesta es SÍ: el que bloquea de verdad es el backend, y
 * un aviso que no cargó no puede dejar sin vender a nadie.
 */
export function usePuedeVender(): boolean {
  const { plan } = useMiPlan()
  return plan === null || plan.puedeOperar
}
