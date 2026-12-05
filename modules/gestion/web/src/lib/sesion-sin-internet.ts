import type { Configuracion } from '../api/config'
import type { Me } from '../api/types'

/**
 * LA CAJA INSTALADA ENTRA SIN INTERNET (30-10-2026).
 *
 * Al abrir, la sesión pregunta al servidor quién es (`/auth/me`) y cómo está
 * configurado el negocio. Sin internet las dos preguntas fallan, y el sistema
 * entendía "no hay sesión" y mandaba al login: la caja que se recargaba sin
 * internet dejaba de vender, justo cuando más falta hace. Así que, SOLO en la
 * caja instalada, lo último que contestó el servidor queda guardado, y sin
 * conexión se usa eso.
 *
 * No abre nada que el servidor no haya abierto antes: hace falta la sesión
 * guardada en el equipo (los tokens), y lo guardado tiene que ser del mismo
 * negocio. Cuando el servidor contesta que la sesión no sirve (un 401), eso
 * manda como siempre. Y lo que se vende sin internet lo vuelve a revisar el
 * servidor al subirlo, con la sesión de verdad.
 *
 * Fuera de la caja nada cambia: el resto del sistema sin internet sigue
 * diciendo que no hay conexión. Se borra al cerrar sesión (`al-cerrar-sesion`).
 */

export const SESION_DE_LA_CAJA = 'gestio.caja-instalada.sesion'

interface Guardada {
  tenant: string
  me?: Me
  config?: Configuracion
}

type Almacen = Pick<Storage, 'getItem' | 'setItem'>

function almacen(): Almacen | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** ¿Se está en la caja instalada? Solo ahí vale lo de este archivo. */
export function estaEnLaCaja(ruta: string = typeof location === 'undefined' ? '' : location.pathname): boolean {
  return ruta === '/caja-instalada' || ruta.startsWith('/caja-instalada/')
}

function leer(a: Almacen | null, tenant: string | null): Guardada | null {
  if (a === null || !tenant) return null
  try {
    const crudo = a.getItem(SESION_DE_LA_CAJA)
    if (!crudo) return null
    const g = JSON.parse(crudo) as Guardada
    return g.tenant === tenant ? g : null
  } catch {
    return null
  }
}

/** Anota lo que contestó el servidor, para la próxima vez que no conteste. */
export function recordarSesionDeLaCaja(datos: { me?: Me; config?: Configuracion }, tenant: string | null, a: Almacen | null = almacen()): void {
  if (a === null || !tenant) return
  try {
    a.setItem(SESION_DE_LA_CAJA, JSON.stringify({ ...(leer(a, tenant) ?? {}), ...datos, tenant }))
  } catch {
    // Sin almacenamiento, la caja sin internet manda al login como antes.
  }
}

/**
 * Lo último que se supo de la sesión, si es del negocio de los tokens
 * guardados. Sin tokens no hay sesión que recuperar.
 */
export function sesionDeLaCaja(
  tenant: string | null,
  hayTokens: boolean,
  a: Almacen | null = almacen(),
): { me: Me | null; config: Configuracion | null } | null {
  if (!hayTokens) return null
  const g = leer(a, tenant)
  if (g === null) return null
  return { me: g.me ?? null, config: g.config ?? null }
}
