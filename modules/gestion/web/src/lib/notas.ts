/**
 * LO COMÚN DE LAS DOS NOTAS.
 *
 * Notas de crédito y notas de débito son la MISMA pantalla con otro signo: una
 * devuelve plata de una venta emitida y la otra cobra algo encima. Las dos
 * listan lo mismo (N°, sobre qué venta, motivo, fecha, total, estado), las dos
 * eligen una venta de un desplegable y las dos tienen que poder descartar un
 * borrador que no llegó a emitirse.
 *
 * Estaban copiadas una de la otra, así que cada arreglo había que hacerlo dos
 * veces —y se hizo una sola: descartar el borrador existía solo en la de débito
 * y el comprobante interno se llamaba "Boleta" en las dos—. Acá vive lo que
 * ambas usan.
 */
import { clp, fechaCorta } from './format'
import { ESTADOS_VIGENTES, nombreDelDocumento } from './estado-venta'
import { numeroParaMostrar } from './numero-de-documento'
import { ventasApi, type Venta } from '../api/ventas'

/**
 * Cuántas ventas recientes se traen para poder nombrarlas.
 *
 * Una nota se hace sobre una venta de estos días, no sobre una de hace dos
 * años, así que no hace falta bajar el historial entero. El número estaba
 * escrito a mano en cuatro lugares.
 */
export const VENTAS_RECIENTES = 300

/** Lo que las notas necesitan saber de una venta para nombrarla. */
export interface VentaNombrable {
  id: string
  tipoDocumento: string
  correlativo: number | null
  /** El que la venta guarda cuando el SII acepta el documento. */
  folio?: number | null
  /** El del papel que se llevó el cliente, desde que se emitió. */
  folioAsignado?: number | null
  fecha?: string
  totales?: { total: number }
}

/**
 * CÓMO SE LLAMA EL DOCUMENTO SOBRE EL QUE VA LA NOTA.
 *
 * "Boleta N° 816", "Factura N° 4", "Comprobante interno N° 2". El nombre sale
 * de `nombreDelDocumento`, que es el único lugar del sistema que sabe cómo se
 * llama cada tipo: escrito a mano acá, el comprobante interno salía como
 * "Boleta" y en la lista de notas aparecía una boleta que no existe.
 *
 * Y el número es el del PAPEL (`numeroParaMostrar`), el mismo que Mis ventas:
 * la boleta 816 salía acá como "Boleta N° 16", el número interno, y el cajero
 * no encontraba la boleta que el cliente tenía en la mano.
 */
export function tituloDeVenta(venta: VentaNombrable): string {
  const nombre = nombreDelDocumento(venta.tipoDocumento)
  const numero = numeroParaMostrar(venta)
  return numero === '' ? `${nombre} en borrador` : `${nombre} ${numero}`
}

/**
 * "Boleta N° 30" a partir del id del comprobante que la nota anula o corrige.
 * Vacío cuando ese documento no está entre las ventas traídas: la pantalla
 * pone un guión, que es honesto, en vez de inventar un nombre.
 */
export function documentoDeOrigen(comprobanteId: unknown, ventas: VentaNombrable[]): string {
  if (typeof comprobanteId !== 'string') return ''
  const venta = ventas.find((v) => v.id === comprobanteId)
  return venta === undefined ? '' : tituloDeVenta(venta)
}

/** La línea del desplegable: "Boleta N° 30 · 24-07 · $1.500". */
export function opcionDeVenta(venta: VentaNombrable): string {
  const partes = [tituloDeVenta(venta)]
  if (venta.fecha !== undefined) partes.push(fechaCorta(venta.fecha))
  partes.push(clp(venta.totales?.total ?? 0))
  return partes.join(' · ')
}

/**
 * SOBRE QUÉ VENTA SE ESTÁ HACIENDO LA NOTA.
 *
 * `no-esta` es el caso que motivó esto: se entra desde "Mis ventas · Anular con
 * nota de crédito" con el id de una venta que no está entre las recientes (don
 * Claudio tiene 195 ventas y se traen las últimas 300, pero con el tiempo son
 * más). El código hacía `?? emitidas[0]` y la nota se armaba sobre LA ÚLTIMA
 * VENTA DEL DÍA: se le devolvía la plata a otro cliente y se anulaba una boleta
 * que nadie pidió anular. Ahora no elige ninguna y lo dice en pantalla.
 */
export type EleccionDeVenta<V> =
  | { estado: 'buscando' }
  | { estado: 'sin-ventas' }
  | { estado: 'elegida'; venta: V }
  | { estado: 'no-esta'; id: string }

export function elegirVenta<V extends { id: string }>(entrada: {
  /** La que la persona eligió en el desplegable. */
  elegida?: string
  /** La que llegó por la URL desde Mis ventas. */
  pedida?: string
  /** Las ventas recientes que trajo el listado. */
  recientes: V[]
  /** La que se fue a buscar por id cuando no estaba entre las recientes. */
  traida?: V | null
  /** Todavía no contestó alguna de las dos consultas. */
  cargando?: boolean
  /**
   * Cuáles ADMITEN la nota que se está haciendo. La que no, no se propone
   * sola: al abrir la pantalla quedaba elegida la última venta del día, que
   * casi siempre es la que el SII todavía no acepta, y lo primero que se veía
   * era un error rojo sobre una venta que nadie había elegido. Si ninguna
   * sirve igual se propone la primera, para que el aviso explique por qué.
   */
  sirve?: (venta: V) => boolean
}): EleccionDeVenta<V> {
  const buscado = entrada.elegida !== undefined && entrada.elegida !== '' ? entrada.elegida : entrada.pedida
  if (buscado !== undefined && buscado !== '') {
    const venta =
      entrada.recientes.find((v) => v.id === buscado) ??
      (entrada.traida != null && entrada.traida.id === buscado ? entrada.traida : undefined)
    if (venta !== undefined) return { estado: 'elegida', venta }
    if (entrada.cargando === true) return { estado: 'buscando' }
    return { estado: 'no-esta', id: buscado }
  }
  if (entrada.cargando === true) return { estado: 'buscando' }
  // Sin venta pedida, la primera que ADMITE la nota es un default cómodo: la
  // persona abrió la pantalla para elegir, y el desplegable muestra cuál quedó.
  const primera = entrada.recientes.find(entrada.sirve ?? (() => true)) ?? entrada.recientes[0]
  return primera === undefined ? { estado: 'sin-ventas' } : { estado: 'elegida', venta: primera }
}

/**
 * Las opciones del desplegable: las recientes, más la venta que se fue a buscar
 * por id cuando no estaba entre ellas. Sin esto, la venta que se acaba de
 * encontrar no aparecía en la lista y el desplegable se veía vacío.
 */
export function opcionesDeVenta<V extends { id: string }>(recientes: V[], traida?: V | null): V[] {
  if (traida == null || recientes.some((v) => v.id === traida.id)) return recientes
  return [traida, ...recientes]
}

/**
 * El borrador que ya existe para esa venta, si lo hay.
 *
 * Crear y emitir son dos llamadas: si la segunda falla (sin CAF falla siempre),
 * el borrador ya quedó guardado y reintentar creaba uno nuevo cada vez. Así se
 * apilaron siete borradores sobre la misma venta.
 */
export function borradorDeLaVenta<N extends { id: string; comprobanteId?: unknown }>(
  borradores: N[],
  ventaId: string,
): N | undefined {
  return borradores.find((n) => n.comprobanteId === ventaId)
}

/** Las ventas recientes, para poder decir sobre qué documento va cada nota. */
export function ventasParaNombrar(): Promise<Venta[]> {
  return ventasApi.listar({ limite: VENTAS_RECIENTES })
}

/**
 * Las ventas sobre las que se puede hacer una nota: solo las que el SII ya vio.
 * Corregir un borrador no tiene sentido, y el backend lo rechaza igual.
 */
export function ventasQueSePuedenCorregir(): Promise<Venta[]> {
  return ventasApi.listar({ estado: [...ESTADOS_VIGENTES], limite: VENTAS_RECIENTES })
}

/**
 * CUÁNTAS VENTAS VIEJAS SE VAN A BUSCAR POR ID PARA NOMBRAR LA LISTA.
 *
 * Son una consulta cada una, así que hay un tope: con una lista de notas muy
 * larga, pedir doscientas ventas de a una cuelga la pantalla por un nombre.
 * Pasado el tope, esas filas siguen mostrando el guión, que es lo que mostraban
 * antes. Con las notas que un negocio hace de verdad no se llega nunca.
 */
export const TOPE_DE_ORIGENES = 25

/**
 * LOS DOCUMENTOS DE ORIGEN QUE NO ESTÁN ENTRE LAS VENTAS TRAÍDAS.
 *
 * La lista de notas dice "sobre Boleta N° 30", y ese nombre sale de las ventas
 * recientes. Pero ahora la nota se puede hacer sobre una venta que NO está
 * entre esas (se la pide por id desde "Mis ventas · Anular con nota de
 * crédito"), y justo esa nota quedaba con un guión: la única que no se podía
 * leer era la que el arreglo vino a hacer posible. Acá salen los ids que hay
 * que ir a buscar de a uno, sin repetir y sin los que ya están.
 */
export function origenesQueFaltan(
  notas: { comprobanteId?: unknown }[],
  conocidas: { id: string }[],
): string[] {
  const yaEstan = new Set(conocidas.map((v) => v.id))
  const faltan: string[] = []
  for (const n of notas) {
    const id = n.comprobanteId
    if (typeof id !== 'string' || id === '' || yaEstan.has(id)) continue
    yaEstan.add(id)
    faltan.push(id)
    if (faltan.length === TOPE_DE_ORIGENES) break
  }
  return faltan
}

/**
 * Las ventas viejas que la lista de notas necesita para nombrarlas, traídas de
 * a una por id. La que no se pueda traer se descarta: una venta que no llega no
 * puede dejar la pantalla de notas sin lista, solo deja esa fila con el guión.
 */
export async function ventasDeLasNotas(
  notas: { comprobanteId?: unknown }[],
  conocidas: { id: string }[],
): Promise<Venta[]> {
  const traidas = await Promise.all(
    origenesQueFaltan(notas, conocidas).map((id) => ventasApi.consultar(id).catch(() => null)),
  )
  return traidas.filter((v): v is Venta => v !== null)
}
