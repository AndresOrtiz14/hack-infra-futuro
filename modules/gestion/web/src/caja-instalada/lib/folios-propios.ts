import type { BloqueApartado, BloqueDelServidor } from '../../api/caja-instalada'
import type { DatosTicket } from '../../components/Ticket'
import type { DocumentoDeLaCaja } from './cobro'

/**
 * LOS FOLIOS PROPIOS DE LA CAJA (30-10-2026): la boleta de verdad sin internet.
 *
 * Desde 2026 el papel de la boleta no necesita el timbre (Res. Ex. SII N° 207):
 * le basta el folio, el nombre del documento, "Verifique en www.sii.cl" y los
 * datos del emisor. El folio es lo único que la caja no puede inventar, así
 * que con internet se aparta un bloque de números que el servidor ya no le da
 * a nadie más (`POST /fiscal/folios/de-la-caja`), y sin internet cada boleta
 * toma el siguiente. Al subir, el documento ante el SII sale con ESE folio.
 *
 * LAS REGLAS, en el orden en que importan:
 *
 * - **Un folio, un papel, nunca dos.** El folio se anota como usado ANTES de
 *   imprimir. Si el programa se cae entre anotar e imprimir se pierde un
 *   número (queda un salto), que es mucho mejor que dos boletas con el mismo.
 * - **Lo usado solo crece.** Al juntar lo que dice el servidor con lo que sabe
 *   la caja se suman los dos: el servidor no conoce las ventas que todavía
 *   esperan en la cola, y olvidarlas sería volver a usar sus folios.
 * - **Un bloque vencido no se usa.** `venceEl` es el día chileno desde el que
 *   sus folios ya no valen ante el SII.
 * - **Sin folios propios, el comprobante provisorio de siempre.** También si
 *   el negocio no emite, si es comprobante interno, si es toda exenta (es
 *   boleta exenta, otro tipo de folio) o si no se conocen los datos del
 *   emisor (sin RUT ni razón social el papel no es una boleta).
 * - **Solo la venta que nunca salió.** Si un intento ya se mandó y no se supo
 *   si llegó, el servidor pudo haberle puesto su propio folio: imprimir otro
 *   número sería un papel que no calza con el documento. Esa va provisoria.
 */

/** La boleta electrónica: la caja solo se aparta de estos (la exenta se emite con internet). */
export const TIPO_DTE_BOLETA = 39
/** Con menos libres que esto, y con internet, se pide otro bloque. */
export const RECARGAR_BAJO = 10
/** Cuántos se apartan cada vez: alcanza para una tarde larga sin internet. */
export const CUANTOS_APARTAR = 30

export interface BloqueDeLaCaja {
  /** `negocio|caja|tipo|desde`: un bloque por fila en la base del computador. */
  clave: string
  negocio: string
  dispositivoId: string
  tipoDte: number
  cafId: string
  desde: number
  hasta: number
  /** Día chileno (AAAA-MM-DD) desde el que ya no sirven; `null` si el servidor no lo dijo. */
  venceEl: string | null
  /** Los que ya salieron: los que imprimió esta caja y los que el servidor ya recibió. */
  usados: number[]
}

export interface DondeEstaLaCaja {
  negocio: string
  dispositivoId: string
}

export function claveDelBloque(donde: DondeEstaLaCaja, tipoDte: number, desde: number): string {
  return `${donde.negocio}|${donde.dispositivoId}|${tipoDte}|${desde}`
}

const DIA_EN_CHILE = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' })

/** "2026-10-30": el día en Chile, que es como el servidor dice el vencimiento. */
export function diaEnChile(fecha: Date): string {
  return DIA_EN_CHILE.format(fecha)
}

/** Sirve hoy: sin vencimiento conocido, o antes del día en que vence. */
export function bloqueVigente(bloque: Pick<BloqueDeLaCaja, 'venceEl'>, hoy: Date): boolean {
  return bloque.venceEl == null || diaEnChile(hoy) < bloque.venceEl
}

function usadosDelRango(b: Pick<BloqueDeLaCaja, 'desde' | 'hasta' | 'usados'>): Set<number> {
  return new Set(b.usados.filter((f) => f >= b.desde && f <= b.hasta))
}

/** Los del bloque que todavía no salieron en ningún papel. */
export function libresDelBloque(b: Pick<BloqueDeLaCaja, 'desde' | 'hasta' | 'usados'>): number {
  return Math.max(b.hasta - b.desde + 1 - usadosDelRango(b).size, 0)
}

/** Cuántas boletas puede imprimir la caja sin internet, contando solo los bloques vigentes. */
export function foliosLibres(bloques: readonly BloqueDeLaCaja[], hoy: Date): number {
  return bloques.filter((b) => bloqueVigente(b, hoy)).reduce((s, b) => s + libresDelBloque(b), 0)
}

/**
 * EL SIGUIENTE FOLIO: primero los bloques que vencen antes (para no perderlos),
 * y dentro de cada uno el número más bajo que no salió. `null` si no queda
 * ninguno vigente.
 */
export function siguienteFolio(bloques: readonly BloqueDeLaCaja[], hoy: Date): { bloque: BloqueDeLaCaja; folio: number } | null {
  const enOrden = bloques
    .filter((b) => bloqueVigente(b, hoy))
    .sort((a, b) => (a.venceEl ?? '9999').localeCompare(b.venceEl ?? '9999') || a.desde - b.desde)
  for (const bloque of enOrden) {
    const usados = usadosDelRango(bloque)
    for (let folio = bloque.desde; folio <= bloque.hasta; folio++) {
      if (!usados.has(folio)) return { bloque, folio }
    }
  }
  return null
}

/** El bloque con ese folio anotado como usado. */
export function conElFolioUsado(bloque: BloqueDeLaCaja, folio: number): BloqueDeLaCaja {
  return bloque.usados.includes(folio) ? bloque : { ...bloque, usados: [...bloque.usados, folio].sort((a, b) => a - b) }
}

/** Con internet y pocos libres: se pide otro bloque antes de que se acaben. */
export function hayQueApartar(libres: number): boolean {
  return libres < RECARGAR_BAJO
}

/** El bloque recién apartado, como se guarda en el computador. */
export function bloqueNuevo(b: BloqueApartado, donde: DondeEstaLaCaja): BloqueDeLaCaja {
  return {
    clave: claveDelBloque(donde, b.tipoDte, b.desde),
    negocio: donde.negocio,
    dispositivoId: donde.dispositivoId,
    tipoDte: b.tipoDte,
    cafId: b.cafId,
    desde: b.desde,
    hasta: b.hasta,
    venceEl: b.venceEl ?? null,
    usados: [],
  }
}

/** Dos versiones del mismo bloque: los datos del más nuevo y los usados de los dos. */
function juntarBloque(local: BloqueDeLaCaja, otro: BloqueDeLaCaja): BloqueDeLaCaja {
  const usados = [...new Set([...local.usados, ...otro.usados])].sort((a, b) => a - b)
  return { ...local, cafId: otro.cafId, hasta: otro.hasta, venceEl: otro.venceEl ?? local.venceEl, usados }
}

export interface ResultadoDeJuntar {
  /** Los que quedan guardados. */
  guardar: BloqueDeLaCaja[]
  /** Las claves que se pueden borrar del computador. */
  borrar: string[]
}

/**
 * LOS QUE EL SERVIDOR DICE QUE YA NO SE PUEDEN IMPRIMIR: los que recibió en
 * una venta y los que se anularon desde Configuración porque la caja se dio
 * por perdida. Para la caja son lo mismo: números que no van en ningún papel.
 */
export function noDisponibles(s: Pick<BloqueDelServidor, 'usados' | 'anulados'>): number[] {
  return [...new Set([...s.usados, ...(s.anulados ?? [])])].sort((a, b) => a - b)
}

/**
 * LO QUE DICE EL SERVIDOR, JUNTO CON LO QUE SABE LA CAJA.
 *
 * Los usados se SUMAN: un folio usado en una venta que todavía espera en la
 * cola el servidor lo ve libre, y la caja no puede creerle. Los anulados
 * cuentan como usados: no se imprimen nunca más.
 *
 * Un bloque se borra del computador solo cuando ya no puede hacer daño: vencido
 * (nunca más se usa) o con todos sus folios recibidos por el servidor (si
 * vuelve en otra lista, vuelve entero usado). Un bloque que el servidor no
 * listó se queda: pudo apartarlo otra pestaña mientras se preguntaba, y
 * borrarlo con folios usados en la cola sería arriesgarse a repetirlos.
 */
export function juntarConElServidor(
  locales: readonly BloqueDeLaCaja[],
  delServidor: readonly BloqueDelServidor[],
  donde: DondeEstaLaCaja,
  hoy: Date,
): ResultadoDeJuntar {
  const porClave = new Map(locales.map((b) => [b.clave, b]))
  const completosEnElServidor = new Set<string>()
  for (const s of delServidor) {
    const nuevo = { ...bloqueNuevo(s, donde), usados: noDisponibles(s) }
    const ya = porClave.get(nuevo.clave)
    porClave.set(nuevo.clave, ya ? juntarBloque(ya, nuevo) : nuevo)
    if (libresDelBloque(nuevo) === 0) completosEnElServidor.add(nuevo.clave)
  }
  const guardar: BloqueDeLaCaja[] = []
  const borrar: string[] = []
  for (const b of porClave.values()) {
    if (!bloqueVigente(b, hoy) || completosEnElServidor.has(b.clave)) borrar.push(b.clave)
    else guardar.push(b)
  }
  return { guardar, borrar }
}

/** Un bloque recién apartado, sumado a lo que ya había (el reintento devuelve el mismo: no se duplica). */
export function conElBloqueNuevo(locales: readonly BloqueDeLaCaja[], nuevo: BloqueDeLaCaja): BloqueDeLaCaja {
  const ya = locales.find((b) => b.clave === nuevo.clave)
  return ya ? juntarBloque(ya, nuevo) : nuevo
}

/**
 * ¿ESTA VENTA SIN INTERNET PUEDE LLEVAR UN FOLIO PROPIO? Solo la boleta
 * afecta de un negocio que emite, con los datos del emisor a mano y que nunca
 * se mandó (ver arriba). El resto sale con el comprobante provisorio.
 */
export function llevaFolioPropio(input: {
  tipoDocumento: DocumentoDeLaCaja
  emiteConSii: boolean
  /** Algún renglón con IVA: toda exenta es boleta exenta, que no se aparta. */
  afecta: boolean
  /** Se conocen el RUT y la razón social del emisor. */
  conEmisor: boolean
  /** El intento ya salió al servidor alguna vez y no se supo si llegó. */
  yaSeMando: boolean
}): boolean {
  return input.tipoDocumento === 'boleta' && input.emiteConSii && input.afecta && input.conEmisor && !input.yaSeMando
}

/**
 * EL PAPEL DE LA BOLETA SIN INTERNET: el ticket de siempre con el folio propio
 * y su tipo, y sin timbre ni QR (no existen hasta que el servidor arme el
 * documento). `piezasDelPapel` le pone "BOLETA ELECTRÓNICA N° folio" y
 * "Verifique en www.sii.cl": es la boleta de verdad.
 */
export function papelDeLaBoletaSinInternet(papel: DatosTicket, folio: number, tipoDte: number): DatosTicket {
  return { ...papel, tipoDocumento: 'boleta', folio, tipoDte, timbrePng: null, qrPng: null, urlConsulta: null }
}

function boletas(n: number): string {
  return n === 1 ? '1 boleta' : `${n} boletas`
}

/**
 * EL AVISO DISCRETO DE VENDER, sin internet y con pocos folios propios. `null`
 * con internet, si el negocio no emite, o si quedan de sobra.
 */
export function avisoDeFoliosPropios(input: { enLinea: boolean; emiteConSii: boolean; libres: number }): string | null {
  if (input.enLinea || !input.emiteConSii || !hayQueApartar(input.libres)) return null
  if (input.libres === 0) return 'No quedan boletas sin internet: sale un comprobante provisorio.'
  return `${input.libres === 1 ? 'Queda' : 'Quedan'} ${boletas(input.libres)} sin internet; después sale un comprobante provisorio.`
}

/** LA LÍNEA DE LA PANTALLA CAJA: cuántas boletas puede imprimir esta caja sin internet. */
export function lineaDeLosFolios(libres: number): string {
  if (libres === 0) return 'Esta caja no tiene boletas para vender sin internet: sin conexión sale un comprobante provisorio.'
  return `Esta caja tiene ${boletas(libres)} para vender sin internet.`
}
