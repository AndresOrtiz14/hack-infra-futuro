import type { Candado } from './cola'

/**
 * UNA SOLA PESTAÑA SUBE A LA VEZ (30-10-2026).
 *
 * Si la caja quedó abierta en dos pestañas (o en el programa y en Chrome), las
 * dos ven la misma cola y las dos quieren subirla al volver internet. El
 * servidor no duplicaría nada (la clave es la misma), pero mandar cada venta
 * dos veces es el doble de espera y de avisos. Con el candado, la que llega
 * segunda no hace nada y la otra sube por las dos.
 *
 * Web Locks donde exista (Chrome y Electron lo tienen): el navegador lo suelta
 * solo si la pestaña se cierra a medio subir. Donde no, un candado anotado en
 * localStorage con vencimiento: si la pestaña que lo tomó se cerró sin
 * soltarlo, vence solo y la siguiente lo toma.
 */

const NOMBRE = 'gestio.caja-instalada.subiendo'
/** Lo que dura el candado anotado si nadie lo suelta. Una subida larga lo renueva antes. */
export const DURACION_DEL_CANDADO_MS = 60_000

interface CandadoAnotado {
  dueno: string
  vence: number
}

/**
 * EL CANDADO EN LOCALSTORAGE. Se anota, se vuelve a leer y solo si sigue
 * siendo el propio se sigue: si otra pestaña escribió en el mismo instante,
 * gana la que escribió última y la otra lo ve al releer.
 */
export function candadoAnotado(
  almacen: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  opciones: { ahora?: () => number; dueno?: string; duracionMs?: number } = {},
): Candado {
  const ahora = opciones.ahora ?? Date.now
  const dueno = opciones.dueno ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const duracion = opciones.duracionMs ?? DURACION_DEL_CANDADO_MS
  const leer = (): CandadoAnotado | null => {
    try {
      const crudo = almacen.getItem(NOMBRE)
      return crudo ? (JSON.parse(crudo) as CandadoAnotado) : null
    } catch {
      return null
    }
  }
  return async (hacer) => {
    const actual = leer()
    if (actual !== null && actual.dueno !== dueno && actual.vence > ahora()) return false
    try {
      almacen.setItem(NOMBRE, JSON.stringify({ dueno, vence: ahora() + duracion }))
    } catch {
      // Sin almacenamiento no hay con quién pelear: se sigue.
      await hacer()
      return true
    }
    if (leer()?.dueno !== dueno) return false
    const renovar = setInterval(() => {
      try {
        almacen.setItem(NOMBRE, JSON.stringify({ dueno, vence: ahora() + duracion }))
      } catch {
        /* se intenta en la próxima */
      }
    }, duracion / 2)
    try {
      await hacer()
    } finally {
      clearInterval(renovar)
      if (leer()?.dueno === dueno) almacen.removeItem(NOMBRE)
    }
    return true
  }
}

/** El candado del navegador: Web Locks si existe, si no el anotado en localStorage. */
export function candadoDelNavegador(): Candado {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  if (locks && typeof locks.request === 'function') {
    return async (hacer) =>
      locks.request(NOMBRE, { ifAvailable: true }, async (candado) => {
        if (candado === null) return false
        await hacer()
        return true
      })
  }
  try {
    return candadoAnotado(localStorage)
  } catch {
    return async (hacer) => {
      await hacer()
      return true
    }
  }
}
