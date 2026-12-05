import { useEffect, useState } from 'react'
import { tokens } from '../api/client'

/**
 * Una venta emitida cuyo cobro todavía no se pudo acreditar en la caja.
 *
 * El POS emite la venta y acredita la caja en dos llamadas separadas: si la
 * segunda falla (o el navegador se cierra en el medio), la venta queda emitida
 * y la plata no entró en ningún lado. Se anota ANTES de intentar el cobro y se
 * borra recién cuando el cobro responde OK, así el bache sobrevive a un cierre
 * del navegador.
 */
export interface CobroPendiente {
  ventaId: string
  clienteId: string
  /**
   * Opcional desde C1: las entradas nuevas guardan solo el medio y el backend
   * resuelve la cuenta. Las viejas (con cuenta) se reintentan tal cual: son
   * cobros válidos.
   */
  cuentaDestinoId?: string
  monto: number
  medioPago: string
  /** ISO. Cuándo se emitió la venta. */
  fecha: string
  /** Lo que se le mostró al cliente, para poder identificarla después. */
  detalle: string
  /**
   * La clave con que se intentó el cobro. El reintento desde Caja usa ESTA y no
   * una nueva: si el cobro sí había entrado y solo se perdió la respuesta, el
   * servidor devuelve el mismo en vez de meter la plata dos veces. Las entradas
   * viejas no la traen y se reintentan con una clave propia, como antes.
   */
  claveIdempotencia?: string
  /**
   * Qué parte del pago es, cuando se pagó con dos medios (1, 2...). Cada parte
   * es un cobro aparte contra la misma venta y se reintenta por su cuenta.
   * Sin esto, la parte dos pisaba a la uno y esa plata se perdía de la lista.
   */
  parte?: number
}

/**
 * La clave con que se reintenta un cobro pendiente: la del intento original si
 * quedó anotada (así el cobro que sí entró no se mete dos veces), o una nueva.
 */
export function claveParaReintentar(cobro: Pick<CobroPendiente, 'claveIdempotencia'>, nueva: () => string): string {
  return cobro.claveIdempotencia ?? nueva()
}

const KEY = () => `gestio:cobros-pendientes:${tokens.tenant ?? 'sin-tenant'}`

type Listener = () => void
const listeners = new Set<Listener>()

/**
 * Cuánto se espera antes de mostrar un cobro que esta misma pestaña anotó y
 * todavía no respondió. Un cobro normal responde en menos de un segundo; uno
 * que pasó este tiempo sin resolverse (falló, o quedó colgado) se muestra.
 */
export const GRACIA_EN_VUELO_MS = 15_000

/**
 * Los cobros que ESTA pestaña anotó y todavía están en vuelo, con la hora en
 * que se anotaron. Vive en memoria a propósito: si el navegador se cierra, al
 * volver ya no está y el pendiente se muestra de inmediato.
 */
const enVuelo = new Map<string, number>()

/** Lo mismo, para leer: la bandeja del servidor esconde con esto lo que esta pestaña está cobrando. */
export const ventasEnVuelo: ReadonlyMap<string, number> = enVuelo

/**
 * Qué pendientes se muestran ahora y cuándo hay que volver a mirar.
 *
 * La nota se escribe antes del cobro para que un fallo o un cierre del
 * navegador no se pierda, pero mostrarla mientras el pedido sigue en vuelo hace
 * aparecer el aviso rojo un instante en cada venta. Un cobro en vuelo se
 * esconde durante la gracia; pasada, aparece aunque nadie lo haya resuelto.
 */
export function cobrosVisibles<T extends Pick<CobroPendiente, 'ventaId'>>(
  list: readonly T[],
  anotadosEnVuelo: ReadonlyMap<string, number>,
  ahora: number,
  gracia = GRACIA_EN_VUELO_MS,
): { visibles: T[]; revisarEnMs: number | null } {
  let revisarEnMs: number | null = null
  const visibles = list.filter((c) => {
    const desde = anotadosEnVuelo.get(c.ventaId)
    if (desde === undefined) return true
    const falta = desde + gracia - ahora
    if (falta <= 0) return true
    revisarEnMs = revisarEnMs === null ? falta : Math.min(revisarEnMs, falta)
    return false
  })
  return { visibles, revisarEnMs }
}

function leer(): CobroPendiente[] {
  try {
    const raw = localStorage.getItem(KEY())
    const list: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? (list as CobroPendiente[]) : []
  } catch {
    return []
  }
}

function escribir(list: CobroPendiente[]): void {
  try {
    localStorage.setItem(KEY(), JSON.stringify(list))
  } catch {
    // Sin localStorage no hay red de contención, pero tampoco rompemos la venta.
  }
  listeners.forEach((l) => l())
}

export const cobrosPendientes = {
  listar: leer,

  anotar(c: CobroPendiente): void {
    enVuelo.set(c.ventaId, Date.now())
    // La misma venta reemplaza a su pendiente anterior; con partes, solo a la misma parte.
    const list = leer().filter((x) => !(x.ventaId === c.ventaId && x.parte === c.parte))
    escribir([...list, c])
  },

  /** Sin `parte`, todo lo pendiente de esa venta; con `parte`, solo esa. */
  resolver(ventaId: string, parte?: number): void {
    enVuelo.delete(ventaId)
    escribir(leer().filter((x) => x.ventaId !== ventaId || (parte !== undefined && x.parte !== parte)))
  },

  suscribir(l: Listener): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

/** Los pendientes viven en localStorage; esto los mantiene al día en pantalla. */
export function useCobrosPendientes(): CobroPendiente[] {
  const [list, setList] = useState<CobroPendiente[]>(leer)
  const [, setTic] = useState(0)
  useEffect(() => cobrosPendientes.suscribir(() => setList(leer())), [])
  const { visibles, revisarEnMs } = cobrosVisibles(list, enVuelo, Date.now())
  // Si hay un cobro escondido, se vuelve a mirar cuando vence su gracia: así
  // uno que falló o quedó colgado aparece sin esperar otro cambio.
  useEffect(() => {
    if (revisarEnMs === null) return
    const t = setTimeout(() => setTic((n) => n + 1), revisarEnMs + 50)
    return () => clearTimeout(t)
  }, [revisarEnMs, list])
  return visibles
}
