import { http } from './client'

/** Un precio especial: lo que paga ESTE cliente contra el de lista. */
export interface PrecioEspecial {
  productoId: string
  nombre: string
  /** El de lista, para poder comparar. */
  precioLista: number
  /** Lo que paga este cliente. */
  precio: number
  /** Cuánto menos (o más) que la lista. Negativo = le sale más caro. */
  diferencia: number
}

export const preciosClienteApi = {
  /** Los precios especiales de un cliente, con el de lista al lado. */
  listar: (clienteId: string) =>
    http.get<PrecioEspecial[]>(`/precios-cliente?clienteId=${encodeURIComponent(clienteId)}`),
  /** Fija (o corrige) el precio de un producto para ese cliente. */
  fijar: (clienteId: string, productoId: string, precio: number) =>
    http.put('/precios-cliente', { clienteId, productoId, precio }),
  /** Lo saca: el cliente vuelve a pagar el precio de lista. */
  quitar: (clienteId: string, productoId: string) =>
    http.del(
      `/precios-cliente?clienteId=${encodeURIComponent(clienteId)}&productoId=${encodeURIComponent(productoId)}`,
    ),
}
