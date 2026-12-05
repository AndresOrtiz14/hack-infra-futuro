import type { Pedido } from '../api/pedidos'
import type { Producto } from '../api/productos'

/**
 * EL PEDIDO QUE RETIRA EL CLIENTE, CARGADO EN VENDER.
 *
 * Auditoría del 19-10: "Entregado" marcaba el pedido y decía "la boleta se hace
 * en Vender", y el cajero tenía que volver a escanear todo lo que ya estaba
 * anotado en el pedido. Ahora los renglones viajan a Vender por el mismo
 * carrito guardado que hace que la cuenta sobreviva a un F5
 * (`lib/carrito-guardado`): Vender lo lee al abrirse.
 *
 * La forma es la del renglón del carrito de Vender (`Item` en `POS.tsx`):
 * si allá cambia, cambia acá.
 */
export interface RenglonParaVender {
  id: string
  productoId: string | null
  descripcion: string
  /** Precio unitario, IVA incluido. */
  precio: number
  tasaIva: '19' | '0'
  cantidad: number
  descuento: number
  unidad: string
}

export function renglonesParaVender(pedido: Pedido, productos: readonly Producto[]): RenglonParaVender[] {
  const porId = new Map(productos.map((p) => [p.id, p]))
  const juntos = new Map<string, RenglonParaVender>()
  pedido.items.forEach((item, i) => {
    const producto = item.productoId === null ? undefined : porId.get(item.productoId)
    const precio = item.precioUnitario ?? producto?.precio ?? 0
    // El mismo producto dos veces en el pedido va en un solo renglón, como en
    // Vender. El renglón libre usa un id propio que no choca con los de Vender.
    const id = producto !== undefined ? producto.id : `pedido-${pedido.id}-${i}`
    const ya = juntos.get(id)
    if (ya !== undefined && ya.precio === precio) {
      ya.cantidad += item.cantidad
      return
    }
    juntos.set(ya === undefined ? id : `${id}-${i}`, {
      id: ya === undefined ? id : `${id}-${i}`,
      productoId: producto?.id ?? null,
      descripcion: item.descripcion,
      precio,
      tasaIva: producto?.tasaIva ?? '19',
      cantidad: item.cantidad,
      descuento: 0,
      unidad: producto?.unidad || 'un',
    })
  })
  return [...juntos.values()]
}

/** El renglón del pedido que no trae precio ni producto de donde sacarlo. */
export function renglonSinPrecio(
  renglones: ReadonlyArray<{ productoId: string; descripcion: string; cantidad: string; precioUnitario: string }>,
): string | null {
  const malo = renglones.find(
    (r) =>
      r.descripcion.trim() !== '' &&
      Number(r.cantidad.replace(',', '.')) > 0 &&
      r.productoId === '' &&
      !(Number(r.precioUnitario) > 0),
  )
  return malo === undefined ? null : malo.descripcion.trim()
}
