import { http } from './client'

/**
 * UNA VENTA AL CONTADO QUE SE EMITIÓ Y CUYO COBRO NO ENTRÓ, según el SERVIDOR.
 *
 * Antes solo lo sabía el navegador que vendió (`lib/cobros-pendientes`): otro
 * equipo no la veía, la respuesta perdida al emitir no la anotaba y "Ya estaba
 * cobrada" la borraba sin rastro. Ahora la bandeja sale de la base.
 */
export interface VentaSinCobro {
  ventaId: string
  tipoDocumento: 'boleta' | 'factura' | 'ticket' | string
  correlativo: number | null
  folio: number | null
  /** ISO. Cuándo se emitió. */
  fecha: string
  sucursalId: string
  clienteId: string
  /** Quién la vendió. */
  vendedor: string | null
  total: number
  cobrado: number
  /** Lo que falta: `total - cobrado`. */
  pendiente: number
  /** Se emitió con la caja de su local abierta: es del turno que se va a cerrar. */
  delTurnoAbierto: boolean
  /** Un administrador dejó constancia de que no se cobró y se anula con nota de crédito. */
  seAnula: { por: string | null; el: string; motivo: string } | null
}

export interface BandejaDeVentasSinCobro {
  ventas: VentaSinCobro[]
  /** Las que esperan cobro, sin las que ya tienen constancia de anulación. */
  cantidad: number
  pendiente: number
}

/** Los medios con que se puede cobrar desde la bandeja. */
export type MedioParaCobrar = 'efectivo' | 'debito' | 'credito' | 'transferencia'

export const ventasSinCobroApi = {
  listar: () => http.get<BandejaDeVentasSinCobro>('/ventas-sin-cobro'),
  /** Con tope de espera, como todo cobro: lleva clave de intento y se reintenta sin duplicar. */
  cobrar: (ventaId: string, medioPago: MedioParaCobrar, claveIdempotencia: string) =>
    http.post<{ id: string; total: number }>(
      `/ventas-sin-cobro/${encodeURIComponent(ventaId)}/cobro`,
      { medioPago, claveIdempotencia },
      { tiempoMaximoMs: 30_000 },
    ),
  /**
   * SE COBRÓ EN SU DÍA (29-11-2026): la venta de un turno ya cerrado queda
   * saldada en la cuenta de su cliente, sin entrar dinero a la caja de hoy.
   * Pide la clave de un administrador; queda en la bitácora con el motivo.
   */
  cobradaEnSuDia: (ventaId: string, clave: string, motivo: string) =>
    http.post<{ ventaId: string; pendiente: number }>(
      `/ventas-sin-cobro/${encodeURIComponent(ventaId)}/cobrada-en-su-dia`,
      { clave, motivo },
    ),
  /** Pide la clave de un administrador; queda en la bitácora con el motivo. */
  anular: (ventaId: string, clave: string, motivo: string) =>
    http.post<{ ventaId: string; pendiente: number }>(`/ventas-sin-cobro/${encodeURIComponent(ventaId)}/anulacion`, {
      clave,
      motivo,
    }),
}
