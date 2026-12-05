import { http } from './client'

/**
 * LAS FACTURAS QUE LE LLEGAN AL NEGOCIO POR LA CASILLA DE INTERCAMBIO DEL SII
 * (F5.6 del ciclo fiscal, 03-12-2026). El servidor ya no las acepta solo: acusa
 * recibo y deja la aceptación o el reclamo para que lo decida un administrador.
 * Todo es solo de administradores, con el módulo fiscal.
 */

export type DecisionSobreLaFactura = 'pendiente' | 'aceptado' | 'reclamado' | 'no_aplica'

export interface FacturaRecibida {
  id: string
  tipoDte: number
  folio: number
  rutEmisor: string
  razonSocialEmisor: string | null
  montoTotal: number | null
  fechaEmision: string | null
  recibidoEn: string
  estadoRecepcion: number
  decision: DecisionSobreLaFactura
  motivo: string | null
  decididoEn: string | null
  /** Hasta cuándo se puede reclamar: ocho días desde que llegó; después se da por aceptada. */
  plazoParaReclamar: string
}

export const facturasRecibidasApi = {
  /** De lo más nuevo a lo más viejo, hasta 200. `pendientes`: solo lo que espera una decisión. */
  listar: (pendientes: boolean) =>
    http.get<FacturaRecibida[]>(`/fiscal/intercambio/recibidos${pendientes ? '?pendientes=true' : ''}`),
  /** Firma la aceptación y se la manda al proveedor. 409 si ya se decidió o no hay a quién contestarle. */
  aceptar: (id: string) => http.post<FacturaRecibida>(`/fiscal/intercambio/${id}/aceptar`),
  /** Firma el reclamo con su motivo (3 a 200 letras) y se lo manda al proveedor. */
  reclamar: (id: string, motivo: string) => http.post<FacturaRecibida>(`/fiscal/intercambio/${id}/reclamar`, { motivo }),
}
