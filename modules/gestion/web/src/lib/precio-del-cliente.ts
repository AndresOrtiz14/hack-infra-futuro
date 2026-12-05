import { precioPorCantidad } from './precios'

/**
 * EL PRECIO ESPECIAL DEL CLIENTE, AL VENDERLE.
 *
 * La ficha del cliente dice "Se aplica solo al vender", pero Vender, Pedidos y
 * Guías cobraban el precio de lista: la leche pactada en $1.000 salía a $1.150.
 * El servidor guarda el precio que manda la pantalla, así que es la pantalla la
 * que tiene que ponerlo.
 *
 * Gana el especial, después el escalón mayorista y después la lista: lo mismo
 * que `ResolverPrecioUseCase` del backend. El especial es un acuerdo con esa
 * persona, y el que lo pactó lo pactó sabiendo cuánto compra.
 */

/** productoId → lo que paga este cliente. */
export type PreciosEspeciales = ReadonlyMap<string, number>

export const SIN_PRECIOS_ESPECIALES: PreciosEspeciales = new Map()

export function preciosEspeciales(lista: ReadonlyArray<{ productoId: string; precio: number }>): PreciosEspeciales {
  return new Map(lista.map((e) => [e.productoId, e.precio]))
}

export interface ProductoConPrecio {
  id: string
  precio: number
  escalonesDePrecio?: Array<{ desde: number; precio: number }>
}

export function precioParaElCliente(
  producto: ProductoConPrecio,
  cantidad: number,
  especiales: PreciosEspeciales,
  /**
   * Guías usa la lista sin escalones, como hasta hoy. Pedidos sí los usa desde
   * la re-auditoría del 19-10: al almacén que pide por caja le toca el
   * mayorista, igual que en el mostrador y que en el servidor.
   */
  { conEscalones = true }: { conEscalones?: boolean } = {},
): number {
  return (
    especiales.get(producto.id) ??
    (conEscalones ? precioPorCantidad(producto.escalonesDePrecio, cantidad) : null) ??
    producto.precio
  )
}

/**
 * Al cambiar de cliente con la cuenta ya armada: el renglón cuyo precio era el
 * que le tocaba al anterior (su especial, o la lista) pasa al que le toca al
 * nuevo. Uno que era otro (la etiqueta de la balanza, un precio puesto a mano)
 * no se toca: ese no lo decide el cliente.
 */
export function precioAlCambiarDeCliente(
  precioActual: number,
  producto: ProductoConPrecio,
  cantidad: number,
  antes: PreciosEspeciales,
  ahora: PreciosEspeciales,
  opciones?: { conEscalones?: boolean },
): number {
  if (precioActual !== precioParaElCliente(producto, cantidad, antes, opciones)) return precioActual
  return precioParaElCliente(producto, cantidad, ahora, opciones)
}

/**
 * Al cambiar la cantidad de un renglón: si su precio era el que tocaba por la
 * cantidad de antes (el pactado, el escalón o la lista), pasa al que toca por
 * la nueva; pedir 24 en vez de 2 baja al mayorista. Uno escrito a mano no se
 * toca.
 */
export function precioAlCambiarDeCantidad(
  precioActual: number,
  producto: ProductoConPrecio,
  cantidadAntes: number,
  cantidadAhora: number,
  especiales: PreciosEspeciales,
): number {
  if (!Number.isFinite(cantidadAhora) || cantidadAhora <= 0) return precioActual
  if (precioActual !== precioParaElCliente(producto, cantidadAntes, especiales)) return precioActual
  return precioParaElCliente(producto, cantidadAhora, especiales)
}
