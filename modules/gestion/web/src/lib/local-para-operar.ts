import type { LocalActivo } from '../api/sucursales'

/**
 * `true` cuando se está mirando "Todos los locales" en un negocio con varios:
 * ahí no hay un local concreto y nada que mueva plata se puede hacer.
 *
 * Antes la caja lo descubría a medio camino: anotaba el ajuste de apertura en
 * la caja viva de otro local y recién después el servidor contestaba "elige en
 * qué local estás". Y Vender dejaba armar la cuenta entera para fallar al
 * cobrar. Con esto se pregunta ANTES de tocar nada.
 */
export function hayQueElegirLocal(local: { alcance: LocalActivo['alcance']; disponibles: readonly unknown[] } | null): boolean {
  return local !== null && local.alcance === 'consolidado' && local.disponibles.length > 1
}

export const MENSAJE_ELEGIR_LOCAL = 'Estás viendo todos los locales juntos. Elige arriba en qué local estás y vuelve a intentarlo.'
