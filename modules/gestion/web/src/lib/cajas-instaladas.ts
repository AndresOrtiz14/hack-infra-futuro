import type { CajaInstalada, FoliosDeLaCajaAnulados, RangoDeFolios } from '../api/cajas-instaladas'
import { fecha, fechaHora } from './format'

/**
 * LAS CAJAS INSTALADAS EN CONFIGURACIÓN (30-10-2026): cómo se dice en la
 * pantalla lo que tiene apartado cada computador, y qué pasa al anular.
 *
 * Fuera del componente para poder probarlo: los textos son la parte que
 * importa, porque anular no se deshace.
 */

/** Cuántos rangos se escriben antes de resumir: más que eso no se lee en una fila. */
const RANGOS_A_LA_VISTA = 4

/**
 * El código corto de una caja: los primeros seis del identificador, en
 * mayúsculas. Es el mismo que muestra la pantalla Caja del computador, para
 * reconocer cuál es cuál cuando hay dos en el mismo local.
 */
export function codigoDeLaCaja(dispositivoId: string): string {
  return dispositivoId.replace(/-/g, '').slice(0, 6).toUpperCase()
}

function unRango(r: RangoDeFolios): string {
  const numeros = r.desde === r.hasta ? `${r.desde}` : `${r.desde} al ${r.hasta}`
  return r.tipoDte === 41 ? `${numeros} (exenta)` : numeros
}

/** "1201 al 1202, 1204 y 1207 al 1209". Con muchos, los primeros y cuántos más. */
export function textoDeRangos(rangos: readonly RangoDeFolios[]): string {
  if (rangos.length === 0) return ''
  const vistos = rangos.slice(0, RANGOS_A_LA_VISTA).map(unRango)
  const resto = rangos.length - vistos.length
  if (resto > 0) return `${vistos.join(', ')} y ${resto === 1 ? 'otro tramo' : `${resto} tramos más`}`
  if (vistos.length === 1) return vistos[0]
  return `${vistos.slice(0, -1).join(', ')} y ${vistos[vistos.length - 1]}`
}

function folios(n: number): string {
  return n === 1 ? '1 folio' : `${n} folios`
}

/** El texto del botón; `null` si no queda nada que anular. */
export function botonDeAnular(caja: Pick<CajaInstalada, 'sinUsar'>): string | null {
  if (caja.sinUsar <= 0) return null
  return caja.sinUsar === 1 ? 'Anular el folio sin usar' : `Anular los ${caja.sinUsar} sin usar`
}

export interface FilaDeLaCaja {
  titulo: string
  local: string
  sinUsar: string
  usados: string
  anulados: string | null
  ultimoUso: string
}

/** Lo que se lee en la fila de una caja. */
export function filaDeLaCaja(caja: CajaInstalada): FilaDeLaCaja {
  return {
    titulo: `Caja ${codigoDeLaCaja(caja.dispositivoId)}`,
    local: caja.local ?? 'Un local que ya no está',
    sinUsar:
      caja.sinUsar === 0
        ? 'Sin folios sin usar'
        : `${folios(caja.sinUsar)} sin usar: ${textoDeRangos(caja.rangosSinUsar)}`,
    usados: caja.usados === 0 ? 'Todavía no sube ninguna venta con sus folios' : `${caja.usados} ${caja.usados === 1 ? 'usado' : 'usados'}`,
    anulados: caja.anulados === 0 ? null : `${caja.anulados} ${caja.anulados === 1 ? 'anulado' : 'anulados'}`,
    ultimoUso:
      caja.ultimoUsoEn === null
        ? `Apartó folios el ${fecha(caja.ultimoApartadoEn)} y nunca usó uno`
        : `Usó uno por última vez el ${fechaHora(caja.ultimoUsoEn)}`,
  }
}

/** Lo que dice la confirmación antes de anular, en el orden en que importa. */
export function loQuePasaAlAnular(caja: CajaInstalada): string[] {
  const codigo = codigoDeLaCaja(caja.dispositivoId)
  const cuales = textoDeRangos(caja.rangosSinUsar)
  return [
    caja.sinUsar === 1
      ? `El folio sin usar de la caja ${codigo} (${cuales}) queda anulado y la caja ya no podrá usarlo.`
      : `Los ${caja.sinUsar} folios sin usar de la caja ${codigo} (${cuales}) quedan anulados y la caja ya no podrá usarlos.`,
    'Si esa caja tiene ventas sin subir con esos folios, quedarán con problema y no van a llegar al sistema.',
    'No se deshace. Esto los anula en el sistema; no hace ningún trámite en el SII.',
  ]
}

/** El aviso después de anular. */
export function textoDelResultado(r: FoliosDeLaCajaAnulados): string {
  const caja = codigoDeLaCaja(r.dispositivoId)
  if (r.anulados === 0) return `La caja ${caja} no tenía folios sin usar: no se anuló nada.`
  return `Listo: se ${r.anulados === 1 ? 'anuló 1 folio' : `anularon ${r.anulados} folios`} de la caja ${caja} (${textoDeRangos(r.rangos)}). Quedan anotados como anulados el ${fecha(r.dia)}.`
}
