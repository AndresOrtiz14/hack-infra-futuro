import type { Remito } from '../api/despacho'
import type { Termino } from './terminologia'
import { segunGenero } from './genero-del-termino'
import { minutosDelCorte } from './dia-del-negocio'

/**
 * TODAS LAS GUÍAS DEL PERÍODO, en palabras del que despacha.
 *
 * La pantalla de Despacho solo mostraba las que faltan facturar: la que se
 * facturó ayer desaparecía y parecía perdida. La pestaña "Todas" las trae
 * todas con su estado, y acá está lo que no es pantalla: cómo se dice cada
 * estado, cuánto suma cada grupo y qué días pide el período.
 */

export type TonoDelEstado = 'green' | 'gray' | 'red' | 'amber'

/**
 * El estado interno ("emitido") no le dice nada al que despacha: se dice qué
 * le falta. Con el género de la palabra del rubro: "Facturada" para la guía,
 * "Facturado" para el reparto.
 */
export function estadoDeLaGuia(estado: string | undefined, t: Termino): { texto: string; tono: TonoDelEstado } {
  if (estado === 'facturado') return { texto: segunGenero(t, 'Facturado', 'Facturada'), tono: 'gray' }
  if (estado === 'anulado') return { texto: segunGenero(t, 'Anulado', 'Anulada'), tono: 'red' }
  if (estado === 'borrador') return { texto: 'Sin guardar', tono: 'amber' }
  return { texto: 'Por facturar', tono: 'green' }
}

export interface GrupoDeGuias {
  cantidad: number
  /** En pesos. Las guías sin precio cuentan en la cantidad pero no suman. */
  total: number
}

export interface ResumenDeGuias {
  porFacturar: GrupoDeGuias
  facturadas: GrupoDeGuias
  anuladas: GrupoDeGuias
}

/** Cuántas hay y cuánto suman, por estado. Lo anulado va aparte: no se despachó. */
export function resumenDeGuias(guias: readonly Remito[]): ResumenDeGuias {
  const vacio = (): GrupoDeGuias => ({ cantidad: 0, total: 0 })
  const resumen: ResumenDeGuias = { porFacturar: vacio(), facturadas: vacio(), anuladas: vacio() }
  for (const g of guias) {
    const grupo =
      g.estado === 'facturado' ? resumen.facturadas : g.estado === 'anulado' ? resumen.anuladas : resumen.porFacturar
    grupo.cantidad += 1
    grupo.total += g.total ?? 0
  }
  return resumen
}

export type AtajoDePeriodo = 'mes' | 'mesPasado'

function diaIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "Este mes" va del primero a hoy; "Mes pasado", del primero al último de ese mes. */
export function periodoDe(atajo: AtajoDePeriodo, hoy: Date = new Date()): { desde: string; hasta: string } {
  if (atajo === 'mesPasado') {
    return {
      desde: diaIso(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)),
      hasta: diaIso(new Date(hoy.getFullYear(), hoy.getMonth(), 0)),
    }
  }
  return { desde: diaIso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: diaIso(hoy) }
}

/**
 * Los días elegidos, de la medianoche del primero al último instante del
 * segundo, EN LA HORA DE ACÁ y dichos en UTC. La guía guarda el momento exacto
 * en que se hizo; mandar "2026-10-01T00:00:00" pelado lo interpretaba el
 * servidor en su hora, tres horas corrida, y la guía de las 22:00 del último
 * día quedaba fuera del mes.
 */
export function limitesDelPeriodo(
  desde: string,
  hasta: string,
  /**
   * A qué hora termina el día del negocio (24-10-2026). Solo para lo que mira
   * las ventas por día (Reportes): con las 05:00, el período va de las 05:00
   * del primero a las 04:59 del día después del último. Lo del SII no la pasa.
   */
  finDelDia?: string | null,
): { desde: string; hasta: string } {
  const corte = minutosDelCorte(finDelDia) * 60_000
  return {
    desde: new Date(new Date(`${desde}T00:00:00`).getTime() + corte).toISOString(),
    hasta: new Date(new Date(`${hasta}T23:59:59.999`).getTime() + corte).toISOString(),
  }
}
