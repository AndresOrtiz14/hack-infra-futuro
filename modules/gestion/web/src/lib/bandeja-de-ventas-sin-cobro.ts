import { tokens } from '../api/client'
import { ventasSinCobroApi, type BandejaDeVentasSinCobro } from '../api/ventas-sin-cobro'
import { cobrosPendientes, GRACIA_EN_VUELO_MS, ventasEnVuelo } from './cobros-pendientes'

/**
 * LA BANDEJA DE VENTAS SIN COBRO, UNA SOLA PARA TODA LA PANTALLA (hallazgo H de
 * la revisión del 30-11).
 *
 * Cada lugar que la mostraba (el aviso de Vender, el de Caja, el freno del
 * cierre) la pedía por su lado, y la volvía a pedir cada vez que el mostrador
 * anotaba o resolvía un cobro: tres `GET /ventas-sin-cobro` por venta, y esa
 * consulta recorre toda la historia del negocio. Ahora se pide una vez por
 * negocio y local (la clave de la caché), la comparten todos, y se vuelve a
 * pedir solo cuando cambia algo de verdad:
 *
 * - otra pantalla cobró o anuló una venta de la bandeja (`recargarLaBandeja`);
 * - un cobro que este mostrador anotó pasó la gracia sin resolverse: falló, y
 *   el servidor ya lo tiene en la bandeja;
 * - se resolvió acá un cobro de una venta que la bandeja mostraba;
 * - al volver a la pestaña, al volver la conexión y cada tanto, si la lectura
 *   no es de hace un momento.
 *
 * Una venta que se cobra bien no la vuelve a pedir: nunca va a estar en ella.
 *
 * Vive fuera de React, como el plan (`mi-plan.ts`), sin proveedor que envolver.
 */

/** Una lectura más nueva que esto no se repite al volver a la pestaña o con el reloj. */
export const UNA_LECTURA_RECIENTE_MS = 5_000

interface Estado {
  /** El negocio y el local de esta lectura (ver `claveDeLaBandeja`). */
  clave: string
  bandeja: BandejaDeVentasSinCobro | null
  leidaEl: number
}

/** La clave de la caché: el negocio y el local que se están mirando. Otra clave es otra bandeja. */
export function claveDeLaBandeja(): string {
  return `${tokens.tenant ?? 'sin-negocio'}|${tokens.sucursal ?? 'todo-el-negocio'}`
}

let estado: Estado = { clave: '', bandeja: null, leidaEl: 0 }
const oyentes = new Set<() => void>()
let enVuelo: Promise<void> | null = null
/** Otra lectura pedida mientras había una en vuelo: la que está puede ser vieja. */
let otraVez = false

function publicar(nuevo: Estado) {
  estado = nuevo
  for (const oyente of oyentes) oyente()
}

function pedir(): Promise<void> {
  const clave = claveDeLaBandeja()
  return ventasSinCobroApi
    .listar()
    .then(
      (bandeja) => {
        // Se cambió de local (o de negocio) mientras se leía: esta no sirve.
        if (clave !== claveDeLaBandeja()) otraVez = true
        else publicar({ clave, bandeja, leidaEl: Date.now() })
      },
      () => {
        // Si no contesta no se inventa una lista vacía: queda la que había de
        // este mismo local, o ninguna (y entonces no se frena nada).
        if (clave !== claveDeLaBandeja()) otraVez = true
        else publicar({ clave, bandeja: estado.clave === clave ? estado.bandeja : null, leidaEl: Date.now() })
      },
    )
    .finally(() => {
      enVuelo = null
      if (otraVez) {
        otraVez = false
        void recargarLaBandeja()
      }
      revisarLosCobrosDeAca()
    })
}

/** La vuelve a pedir. Si ya hay una lectura en vuelo, se hace otra al terminar (una, no varias). */
export function recargarLaBandeja(): Promise<void> {
  if (enVuelo) {
    otraVez = true
    return enVuelo
  }
  enVuelo = pedir()
  return enVuelo
}

/**
 * UNA LECTURA DE AHORA, PARA EL CIERRE (hallazgo 1.2 del ciclo del 01-12). La
 * compartida se vuelve a pedir con el reloj o al cambiar de local: si la cajera
 * estuvo una hora en otra pantalla, el freno del cierre miraba la lista de hace
 * una hora, y una venta sin cobro hecha en otro computador no lo frenaba. El
 * servidor no lo revisa al cerrar: este freno es la única barrera.
 *
 * Pide una lectura que empiece después de este llamado (si hay una en vuelo,
 * empezó antes: se espera y se pide otra) y devuelve la bandeja que quedó. La
 * comparten todas las pantallas: el aviso del cierre se pone al día solo. Si
 * el servidor no contesta, queda la que había (como en `pedir`).
 */
export async function leerLaBandejaAhora(): Promise<BandejaDeVentasSinCobro | null> {
  if (enVuelo) await enVuelo
  // Al terminar, la que estaba en vuelo pudo dejar otra pedida: esa ya empezó después.
  await (enVuelo ?? recargarLaBandeja())
  return laBandeja()
}

/**
 * La pide si todavía no se leyó para este negocio y local, o si la lectura es
 * más vieja que `masViejaQueMs`. Si ya hay una en vuelo, esa sirve.
 */
export function asegurarLaBandeja(masViejaQueMs = Number.POSITIVE_INFINITY): void {
  if (enVuelo) return
  if (estado.clave !== claveDeLaBandeja() || Date.now() - estado.leidaEl >= masViejaQueMs) void recargarLaBandeja()
}

/** La bandeja de este negocio y local, o `null` si todavía no se sabe. */
export function laBandeja(): BandejaDeVentasSinCobro | null {
  return estado.clave === claveDeLaBandeja() ? estado.bandeja : null
}

export function suscribirALaBandeja(oyente: () => void): () => void {
  escucharLosCobrosDeAca()
  oyentes.add(oyente)
  revisarLosCobrosDeAca()
  return () => {
    oyentes.delete(oyente)
  }
}

// --- Los cobros que anota este mostrador -----------------------------------

let escuchando = false
let anotadasAntes = new Set<string>()
/** Ventas cuyo cobro pasó la gracia y por las que ya se preguntó: no se pregunta dos veces. */
const yaPreguntadas = new Set<string>()
let reloj: ReturnType<typeof setTimeout> | null = null

function ventasEnLaBandeja(): Set<string> {
  return new Set((laBandeja()?.ventas ?? []).map((v) => v.ventaId))
}

function escucharLosCobrosDeAca() {
  if (escuchando) return
  escuchando = true
  anotadasAntes = new Set(cobrosPendientes.listar().map((c) => c.ventaId))
  cobrosPendientes.suscribir(() => {
    const anotadas = new Set(cobrosPendientes.listar().map((c) => c.ventaId))
    const enLaBandeja = ventasEnLaBandeja()
    // Se resolvió acá el cobro de una venta que la bandeja mostraba: ya no está.
    const resueltaQueSeVeia = [...anotadasAntes].some((id) => !anotadas.has(id) && enLaBandeja.has(id))
    anotadasAntes = anotadas
    if (resueltaQueSeVeia) void recargarLaBandeja()
    else revisarLosCobrosDeAca()
  })
}

/**
 * Un cobro anotado por este mostrador que pasa la gracia sin resolverse falló:
 * el servidor ya tiene la venta en la bandeja. Se pregunta una vez, cuando la
 * gracia vence, y no antes (mientras está en vuelo no se muestra igual).
 */
function revisarLosCobrosDeAca() {
  if (reloj !== null) {
    clearTimeout(reloj)
    reloj = null
  }
  if (oyentes.size === 0) return
  const enLaBandeja = ventasEnLaBandeja()
  const ahora = Date.now()
  let espera: number | null = null
  for (const c of cobrosPendientes.listar()) {
    if (enLaBandeja.has(c.ventaId) || yaPreguntadas.has(c.ventaId)) continue
    // Solo los que anotó esta pestaña: los de antes ya los trajo la lectura.
    const desde = ventasEnVuelo.get(c.ventaId)
    if (desde === undefined) continue
    const falta = desde + GRACIA_EN_VUELO_MS - ahora
    espera = espera === null ? falta : Math.min(espera, falta)
  }
  if (espera === null) return
  reloj = setTimeout(
    () => {
      reloj = null
      const enLaBandejaAhora = ventasEnLaBandeja()
      const vencidas = cobrosPendientes
        .listar()
        .filter((c) => !enLaBandejaAhora.has(c.ventaId) && !yaPreguntadas.has(c.ventaId))
        .filter((c) => {
          const desde = ventasEnVuelo.get(c.ventaId)
          return desde !== undefined && desde + GRACIA_EN_VUELO_MS <= Date.now()
        })
      if (vencidas.length === 0) return revisarLosCobrosDeAca()
      vencidas.forEach((c) => yaPreguntadas.add(c.ventaId))
      void recargarLaBandeja()
    },
    Math.max(0, espera) + 50,
  )
}
