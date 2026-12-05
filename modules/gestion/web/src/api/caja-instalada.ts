import { api, enElLocal } from './client'
import type { LineaVenta } from './ventas'

/**
 * LA VENTA DE LA CAJA INSTALADA, ENTERA, EN UNA SOLA LLAMADA (30-10-2026).
 *
 * El mostrador del sistema vende en cuatro pasos (borrador, emitir, cobrar,
 * redondeo) y cada corte entre uno y otro deja algo a medias: una boleta sin
 * su cobro, un cobro sin su redondeo. La caja instalada va a vender también sin
 * internet, y una venta que espera en la cola no puede quedar partida en
 * cuatro. Por eso el servidor la recibe completa y la hace él, entera o nada.
 *
 * Es IDEMPOTENTE por `claveIdempotencia`: la misma clave es la misma venta, y
 * repetir la llamada (el wifi que se cortó, el "Reintentar") devuelve la que ya
 * existía en vez de emitir otra boleta o cobrar dos veces.
 */

/** Un pago de la venta: el medio y lo que le imputa. Sin pagos es fiado. */
export interface PagoDeLaCaja {
  medioPago: 'efectivo' | 'debito' | 'credito' | 'transferencia'
  /** El total EXACTO del documento; el redondeo del efectivo va aparte. */
  monto: number
  cuentaDestinoId?: string
}

export interface VentaDeLaCaja {
  /** Una por venta (máximo 90), la misma en cada reintento. */
  claveIdempotencia: string
  /** El reloj del computador cuando se apretó Cobrar (ISO). */
  hechaEn: string
  /** El reloj del computador cuando sale ESTE intento (ISO): con las dos, el servidor corrige un reloj corrido. */
  enviadaEn: string
  tipoDocumento: 'boleta' | 'factura' | 'ticket'
  /** Sin él, la venta va al Consumidor Final del negocio. */
  clienteId?: string
  lineas: LineaVenta[]
  autorizacionDescuentoId?: string
  /** Vacío es fiado: sale a crédito y no entra plata. */
  pagos: PagoDeLaCaja[]
  /** Las monedas del redondeo a $10, entre -5 y 5 y nunca 0. Solo con un pago en efectivo. */
  redondeoEfectivo?: number
  /**
   * El folio con que la caja YA IMPRIMIÓ la boleta sin internet, de los que se
   * apartó (`foliosDeLaCaja`). Solo en boletas y siempre con `dispositivoId`:
   * el documento ante el SII sale con este número, el mismo del papel.
   */
  folio?: number
  /** La caja que imprimió la boleta con ese folio. */
  dispositivoId?: string
}

export interface VentaDeLaCajaRegistrada {
  ventaId: string
  correlativo: number
  /** La clave ya era de una venta: esta llamada no hizo nada nuevo. */
  yaExistia: boolean
}

/**
 * La venta que no subió y se descarta, con la clave de un administrador. Lo
 * demás es lo que queda en la bitácora: cuánto era, cuándo se hizo y, si la
 * boleta ya salió con su folio, cuál (el dueño recibe un aviso).
 */
export interface DescarteDeLaVenta {
  clave: string
  claveIdempotencia: string
  total: number
  hechaEn: string
  folio?: number
  dispositivoId?: string
  /** Lo que dijo el servidor al rechazarla. */
  problema?: string
}

/** Un bloque de folios que el servidor le apartó a esta caja. */
export interface BloqueApartado {
  tipoDte: number
  desde: number
  hasta: number
  cafId: string
  /** Día chileno (AAAA-MM-DD) desde el que estos folios ya no sirven. */
  venceEl?: string | null
  /** La clave ya había apartado este bloque: es un reintento, no folios nuevos. */
  yaExistia?: boolean
}

/** Un bloque de la caja como lo lista el servidor, con los folios que ya recibió en una venta. */
export interface BloqueDelServidor extends BloqueApartado {
  reservaId: string
  usados: number[]
  /**
   * Los que se anularon desde Configuración porque la caja se dio por perdida
   * (30-10-2026): ya no valen y nunca se imprimen. Opcional: el servidor de
   * antes no lo manda.
   */
  anulados?: number[]
  quedan: number
}

/** Lo mismo que espera el mostrador: un pedido que nunca vuelve no deja la caja colgada. */
const ESPERA_MAXIMA_MS = 30_000

export const cajaInstaladaApi = {
  /**
   * Con `sucursal`, la venta va a ese local aunque en este equipo se haya
   * elegido otro después: la venta que sube de la cola es del local donde se
   * hizo (al que tiene un local asignado el servidor le ignora el dato igual).
   */
  registrarVenta: (venta: VentaDeLaCaja, sucursal?: string | null) =>
    api<VentaDeLaCajaRegistrada>('/ventas/de-la-caja', {
      method: 'POST',
      body: JSON.stringify(venta),
      tiempoMaximoMs: ESPERA_MAXIMA_MS,
      ...enElLocal(sucursal),
    }),

  /**
   * DESCARTAR UNA VENTA QUE NO SUBIÓ (28-11-2026): con la clave de un
   * administrador, y queda en la bitácora del local donde se hizo. 409
   * `CLAVE_INCORRECTA` si la clave no es de un administrador.
   */
  descartarVenta: (descarte: DescarteDeLaVenta, sucursal?: string | null) =>
    api<{ descartada: true }>('/mostrador/venta-descartada', {
      method: 'POST',
      body: JSON.stringify(descarte),
      tiempoMaximoMs: ESPERA_MAXIMA_MS,
      ...enElLocal(sucursal),
    }),

  /**
   * LOS FOLIOS DE LA CAJA (30-10-2026): la caja se aparta números de boleta
   * con internet para imprimir la boleta de verdad cuando se quede sin. La
   * clave hace que el reintento de un pedido que se cortó devuelva el mismo
   * bloque y no aparte otro. 409 `SIN_FOLIOS_PARA_LA_CAJA` si no hay.
   */
  apartarFolios: (pedido: { dispositivoId: string; tipoDte: 39; cantidad: number; claveIdempotencia: string }) =>
    api<BloqueApartado>('/fiscal/folios/de-la-caja', {
      method: 'POST',
      body: JSON.stringify(pedido),
      tiempoMaximoMs: ESPERA_MAXIMA_MS,
    }),

  /** Los bloques de esta caja, con los folios que el servidor ya vio usados. */
  foliosDeLaCaja: (dispositivoId: string) =>
    api<BloqueDelServidor[]>(`/fiscal/folios/de-la-caja?dispositivoId=${encodeURIComponent(dispositivoId)}`, {
      tiempoMaximoMs: ESPERA_MAXIMA_MS,
    }),
}
