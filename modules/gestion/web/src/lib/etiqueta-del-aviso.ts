import type { LocalActivo } from '../api/sucursales'

/**
 * LA LÍNEA CHICA BAJO CADA AVISO DE LA CAMPANA: de dónde es y si se repitió.
 *
 * Desde el 19-10-2026 el aviso de un local (la caja sin cerrar, el stock bajo)
 * se ve solo en ese local o mirando todos. Mirando todos, dice de cuál es: "La
 * caja sigue abierta" no sirve si no se sabe en qué local.
 */
export function etiquetaDelAviso(
  aviso: { esParaTodoElTenant: boolean; sucursalId?: string | null },
  local: Pick<LocalActivo, 'alcance' | 'disponibles'> | null,
  repeticiones: number,
): string | null {
  const nombreDelLocal =
    aviso.sucursalId && local?.alcance !== 'una'
      ? (local?.disponibles.find((s) => s.id === aviso.sucursalId)?.nombre ?? null)
      : null
  const partes = [
    nombreDelLocal ? `En ${nombreDelLocal}` : aviso.esParaTodoElTenant ? 'Para todo el negocio' : null,
    repeticiones > 1 ? `Se repitió ${repeticiones} veces` : null,
  ].filter((p): p is string => p !== null)
  return partes.length > 0 ? partes.join(' · ') : null
}
