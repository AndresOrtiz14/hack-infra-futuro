import type { ItemPedido } from '../api/pedidos'
import type { Promocion } from '../api/promociones'
import { rebajasDelCarrito, type CategoriaDe } from './promociones'

/**
 * LO QUE EL CLIENTE NO SE QUEDÓ.
 *
 * El almacén pidió 20 y se queda con 15. Sin anotar los 5 que volvieron, el
 * reparto boleteaba los 20: se le cobraba mercadería que está de vuelta en el
 * camión, y el stock quedaba mintiendo. Acá se arma lo que viaja al servidor y
 * lo que hay que cobrar en la puerta.
 */

/** Cuánto volvió de cada item, tal cual lo escribió el repartidor. */
export type DevueltoPorItem = Record<string, string>

/**
 * Los renglones que SÍ se pueden devolver.
 *
 * Dos reglas, y las dos son del servidor:
 *
 * - Lo escrito a mano ("flete") no está en el catálogo: no tiene stock al que
 *   volver y el servidor no lo sabría descontar de lo que factura.
 * - El producto que aparece en DOS renglones del mismo pedido tampoco. La
 *   devolución viaja por producto, y el servidor le resta esa cantidad a cada
 *   renglón de ese producto por separado: devolver 3 de dos renglones de 6
 *   facturaría 6 en vez de 9, y el cliente se llevaría mercadería sin pagar.
 *   Mientras la API no distinga el renglón, no se ofrece.
 */
export function renglonesDevolvibles(items: ItemPedido[]): ItemPedido[] {
  const veces = new Map<string, number>()
  for (const i of items) {
    if (i.productoId !== null) veces.set(i.productoId, (veces.get(i.productoId) ?? 0) + 1)
  }
  return items.filter((i) => i.productoId !== null && veces.get(i.productoId) === 1)
}

function cuantoVolvio(item: ItemPedido, devuelto: DevueltoPorItem, devolvibles: Set<string>): number {
  if (!devolvibles.has(item.id)) return 0
  const escrito = Number((devuelto[item.id] ?? '').replace(',', '.'))
  if (!Number.isFinite(escrito) || escrito <= 0) return 0
  // No puede volver más de lo que se llevó: el camión no regala mercadería.
  return Math.min(escrito, item.cantidad)
}

/** Los ids de renglón que se pueden devolver, para mirarlos de a uno. */
function idsDevolvibles(items: ItemPedido[]): Set<string> {
  return new Set(renglonesDevolvibles(items).map((i) => i.id))
}

/**
 * Las devoluciones que entiende el servidor: por producto del catálogo. Lo que
 * se escribió a mano (sin producto) no se puede devolver al stock, así que no
 * viaja.
 */
export function devolucionesParaMarcar(
  items: ItemPedido[],
  devuelto: DevueltoPorItem,
): Array<{ productoId: string; cantidad: number }> {
  const devolvibles = idsDevolvibles(items)
  const porProducto = new Map<string, number>()
  for (const item of items) {
    const cantidad = cuantoVolvio(item, devuelto, devolvibles)
    if (cantidad <= 0 || item.productoId === null) continue
    porProducto.set(item.productoId, (porProducto.get(item.productoId) ?? 0) + cantidad)
  }
  return [...porProducto.entries()].map(([productoId, cantidad]) => ({ productoId, cantidad }))
}

/** Lo que hay que cobrar en la puerta: el pedido menos lo que volvió, y menos la promo si hay. */
export function aCobrarEnLaPuerta(
  items: ItemPedido[],
  devuelto: DevueltoPorItem,
  promociones: Promocion[] = [],
  categoriaDe?: CategoriaDe,
): number {
  return cobroEnLaPuerta(items, devuelto, promociones, categoriaDe).aCobrar
}

/**
 * LO QUE VA A DECIR LA BOLETA DE LA ENTREGA (revisión del 28-11-2026).
 *
 * La boleta del reparto pasa por las promociones, igual que la del mostrador:
 * el servidor se las aplica a lo que el cliente se QUEDÓ. "Poner $X" sugería
 * el total sin la promo, el repartidor cobraba más que la boleta y el cobro se
 * rechazaba al cerrar la ruta. Se calcula con el mismo espejo de Vender
 * (`promociones.ts`): si los dos se separan, manda el servidor.
 */
export function cobroEnLaPuerta(
  items: ItemPedido[],
  devuelto: DevueltoPorItem,
  promociones: Promocion[] = [],
  categoriaDe?: CategoriaDe,
): { aCobrar: number; rebaja: number } {
  const devolvibles = idsDevolvibles(items)
  // Lo que se quedó, renglón por renglón. Lo devuelto entero no va en la boleta.
  const lineas = items
    .map((i) => ({
      id: i.id,
      productoId: i.productoId,
      cantidad: i.cantidad - cuantoVolvio(i, devuelto, devolvibles),
      precio: i.precioUnitario ?? 0,
      descuento: 0,
    }))
    .filter((l) => l.cantidad > 0)
  const total = lineas.reduce((suma, l) => suma + l.precio * l.cantidad, 0)
  const vigentes = promociones.filter((p) => p.vigente)
  const rebaja = rebajasDelCarrito(vigentes, lineas, categoriaDe).reduce((suma, r) => suma + r.descuento, 0)
  return { aCobrar: Math.max(0, Math.round(total - rebaja)), rebaja }
}

/** Si el repartidor anotó alguna devolución. */
export function hayDevoluciones(items: ItemPedido[], devuelto: DevueltoPorItem): boolean {
  const devolvibles = idsDevolvibles(items)
  return items.some((i) => cuantoVolvio(i, devuelto, devolvibles) > 0)
}
