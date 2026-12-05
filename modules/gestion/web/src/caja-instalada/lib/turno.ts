import { seCerroLaCajaAlCobrar } from '../../lib/turno-al-cobrar'

/**
 * SIN CAJA ABIERTA NO SE VENDE (30-10-2026).
 *
 * El mostrador del sistema deja vender con la caja cerrada, avisando. La caja
 * instalada no: ella ES la caja. Lo cobrado sin turno entraba a la cuenta sin
 * que ningún cierre lo contara, y al abrir después el sistema decía en rojo
 * "Había $69.160 más que lo anotado", que era justo esa plata. Así que con la
 * caja cerrada no se cobra: primero se abre.
 */

/** `null` cuando no se sabe (todavía no contesta, o no hay cómo preguntar). */
export type HayTurno = boolean | null | undefined

/** ¿Vender se muestra cerrada? Solo cuando se sabe que no hay turno: mientras se pregunta, no se tapa nada. */
export function vendeConLaCajaCerrada(hayTurno: HayTurno): boolean {
  return hayTurno === false
}

export const AVISO_CAJA_CERRADA = 'La caja está cerrada. Ábrela para cobrar: la cuenta queda guardada.'
export const AVISO_CERRADA_EN_OTRO_EQUIPO = 'La caja se cerró en otro equipo. Ábrela de nuevo para cobrar: la cuenta queda guardada.'

/**
 * LA PREGUNTA DE ANTES DE MANDAR LA VENTA. La pantalla puede creer que la
 * caja está abierta y que la hayan cerrado en el notebook del dueño (la misma
 * idea de `seCerroLaCajaAlCobrar` en el mostrador). Aquí, a diferencia de allá,
 * cerrada frena siempre, no solo la primera vez.
 *
 * Si no se pudo preguntar (`null`), se sigue: la venta igual necesita al
 * servidor, y él es el que decide.
 */
export function alCobrar(antes: HayTurno, ahora: boolean | null): { sigue: true } | { sigue: false; aviso: string } {
  if (ahora !== false) return { sigue: true }
  return { sigue: false, aviso: seCerroLaCajaAlCobrar(antes, ahora) ? AVISO_CERRADA_EN_OTRO_EQUIPO : AVISO_CAJA_CERRADA }
}
