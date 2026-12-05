import { http } from './client'

export interface ItemRemito {
  id?: string
  productoId?: string | null
  descripcion: string
  cantidad: number
  /** null cuando la guía se emitió sin valorizar. */
  precioUnitario?: number | null
}

export interface Remito {
  id: string
  /** El correlativo de la guía. El backend lo llama `numero`. */
  numero?: number | null
  estado?: string
  fecha?: string
  clienteId?: string
  /** Con precios en todos sus ítems: sin esto no se puede facturar. */
  valorizado?: boolean
  total?: number | null
  items?: ItemRemito[]
  [k: string]: unknown
}

export interface CrearRemitoInput {
  clienteId: string
  fecha: string
  items?: ItemRemito[]
}

export const despachoApi = {
  pendientes: () => http.get<Remito[]>('/remitos/pendientes-facturar'),
  /** Todas las guías emitidas entre dos instantes (ISO): por facturar, facturadas y anuladas. */
  delPeriodo: (desde: string, hasta: string) =>
    http.get<Remito[]>(`/remitos?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`),
  consultar: (id: string) => http.get<Remito>(`/remitos/${id}`),
  crear: (input: CrearRemitoInput) => http.post<{ id: string }>('/remitos', input),
  emitir: (id: string) => http.post(`/remitos/${id}/emitir`),
  /**
   * Anular pide la clave de un administrador (revisión del 28-11-2026, #58):
   * devuelve al stock todo lo que salió en el camión.
   */
  anular: (id: string, clave: string) => http.post(`/remitos/${id}/anular`, { clave }),
  /**
   * Enlaza la guía con la venta que la factura. La venta hay que crearla antes
   * (con `remitoOrigenId`, para que el stock no se descuente dos veces).
   */
  facturar: (id: string, ventaId: string) => http.post(`/remitos/${id}/facturar`, { ventaId }),
}
