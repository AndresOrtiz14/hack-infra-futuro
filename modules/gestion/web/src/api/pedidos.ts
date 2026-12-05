import { http } from './client'

export interface ItemPedido {
  id: string
  productoId: string | null
  descripcion: string
  cantidad: number
  precioUnitario: number | null
}

export interface Pedido {
  id: string
  clienteId: string
  fechaEntrega: string
  estado: 'pendiente' | 'preparado' | 'en_camino' | 'entregado' | 'anulado'
  notas: string | null
  documentoId: string | null
  /** A dónde se lleva, o `null` si va a la dirección de la ficha del cliente. */
  direccionEntrega: string | null
  /** El teléfono al que se llama si nadie abre. */
  telefonoContacto: string | null
  /** Quién lo lleva. `null` mientras no salió. */
  repartidorId: string | null
  items: ItemPedido[]
  /** Lo que suma el pedido, para saber cuánto va a cobrar el repartidor. */
  total: number
}

export const pedidosApi = {
  /** Los que hay que entregar, del día más cercano al más lejano. */
  pendientes: () => http.get<Pedido[]>('/pedidos'),
  consultar: (id: string) => http.get<Pedido>(`/pedidos/${id}`),
  tomar: (body: {
    clienteId: string
    fechaEntrega: string
    notas?: string
    /** A dónde se lleva, cuando no es la dirección de la ficha del cliente. */
    direccionEntrega?: string
    telefonoContacto?: string
    items: Array<{ productoId?: string | null; descripcion: string; cantidad: number; precioUnitario?: number | null }>
  }) => http.post<{ id: string }>('/pedidos', body),
  preparar: (id: string) => http.patch<void>(`/pedidos/${id}/preparar`),
  /** Salió a reparto y con quién: la plata todavía no volvió. */
  despachar: (id: string, repartidorId: string) =>
    http.patch<void>(`/pedidos/${id}/despachar`, { repartidorId }),
  /**
   * Se entregó. Con `documentoId` queda atado a la venta o guía que lo
   * respalda; sin él es la entrega que retira el cliente en el mostrador, y la
   * boleta sale de Vender.
   */
  entregar: (id: string, documentoId?: string) =>
    http.patch<void>(`/pedidos/${id}/entregar`, documentoId === undefined ? {} : { documentoId }),
  /**
   * A quién se le puede dar el pedido: id y nombre de la gente activa.
   *
   * No es `GET /usuarios`: esa lista es del dueño (lleva correos y permisos) y
   * al que atiende el mostrador le llegaba vacía, así que no podía despachar.
   */
  repartidores: () => http.get<Array<{ id: string; nombre: string }>>('/pedidos/repartidores'),
  anular: (id: string) => http.patch<void>(`/pedidos/${id}/anular`),
}
