import type { Promocion } from '../../api/promociones'
import { mismaCategoria, type RebajaAplicada } from '../../lib/promociones'
import { vigenciaDePromo } from '../../lib/vigencia-de-promo'

/**
 * LAS PROMOCIONES ACTIVAS EN LA CAJA (17-11-2026). Un botón al lado de Cobrar
 * abre la lista de las promos que corren hoy, con su detalle, y al elegir una
 * se agrega a la cuenta lo que falta para completarla. Así el combo se arma
 * con un toque en vez de buscar producto por producto.
 *
 * Esto NO calcula la rebaja: eso lo hacen `rebajasDelCarrito` (lo que se ve) y
 * el servidor (lo que se cobra). Acá solo se describe la promo y se dice qué
 * productos faltan; la rebaja aparece sola cuando están en la cuenta.
 */

/** Lo que la lista necesita saber de un producto. */
export interface ProductoDeLaPromo {
  id: string
  nombre: string
  precio: number
  categoria?: string | null
}

/** Un producto que la promo lleva, con su precio de góndola. */
export interface LoQueLleva {
  productoId: string
  nombre: string
  cantidad: number
  /** Precio por unidad, sin la promo. */
  precio: number
  /** `false` si el producto ya no está o está apagado en este local: no se puede agregar. */
  disponible: boolean
}

export interface DetalleDePromo {
  id: string
  nombre: string
  tipo: Promocion['tipo']
  /** Lo corto, como lo dice el sistema: "El combo sale $3.990", "Llevando 3, $3.000", "20% de descuento". */
  oferta: string
  /** Qué lleva, en una línea: "2 Marraqueta + 1 Leche entera", "Cualquiera de Bebidas". */
  queLleva: string
  lleva: LoQueLleva[]
  /** Lo que costaría sin la promo y con ella. `null` si depende de qué se elija (las de categoría). */
  precioNormal: number | null
  precioConPromo: number | null
  ahorro: number | null
  /** "Siempre", "hasta el 30-11-2026"… */
  vigencia: string
  /** Las de una categoría entera: los productos que se pueden elegir. Vacío en las otras. */
  paraElegir: ProductoDeLaPromo[]
  /** Si se puede agregar a la cuenta con un toque (las de categoría se eligen producto por producto). */
  sePuedeAgregar: boolean
}

const porcentajeEnTexto = (n: number) => `${n.toLocaleString('es-CL')}%`
const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`

/** El detalle de una promo para la lista de la caja. */
export function detalleDePromo(promo: Promocion, productos: ReadonlyMap<string, ProductoDeLaPromo>, todos: readonly ProductoDeLaPromo[] = []): DetalleDePromo {
  const vigencia = vigenciaDePromo(promo.desde, promo.hasta)
  const llevaDe = (productoId: string, cantidad: number): LoQueLleva => {
    const p = productos.get(productoId)
    return { productoId, nombre: p?.nombre ?? 'Un producto que ya no está', cantidad, precio: p?.precio ?? 0, disponible: p !== undefined }
  }
  const base = { id: promo.id, nombre: promo.nombre, tipo: promo.tipo, vigencia, paraElegir: [] as ProductoDeLaPromo[] }

  if (promo.tipo === 'combo') {
    const lleva = promo.items.map((i) => llevaDe(i.productoId, i.cantidad))
    const precioNormal = lleva.reduce((s, l) => s + Math.round(l.precio * l.cantidad), 0)
    const precioConPromo = promo.precio ?? 0
    return {
      ...base,
      oferta: `El combo sale ${pesos(precioConPromo)}`,
      queLleva: lleva.map((l) => `${l.cantidad} ${l.nombre}`).join(' + '),
      lleva,
      precioNormal,
      precioConPromo,
      ahorro: Math.max(0, precioNormal - precioConPromo),
      sePuedeAgregar: lleva.length > 0 && lleva.every((l) => l.disponible),
    }
  }

  if (promo.tipo === 'llevando' && promo.categoria) {
    const paraElegir = todos.filter((p) => mismaCategoria(p.categoria, promo.categoria)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    return {
      ...base,
      oferta: `Llevando ${promo.cantidad ?? 0}, ${pesos(promo.precio ?? 0)}`,
      queLleva: `Cualquiera de ${promo.categoria}`,
      lleva: [],
      precioNormal: null,
      precioConPromo: promo.precio ?? null,
      ahorro: null,
      paraElegir,
      sePuedeAgregar: false,
    }
  }

  if (promo.tipo === 'llevando') {
    const cantidad = promo.cantidad ?? 0
    const lleva = promo.productoId ? [llevaDe(promo.productoId, cantidad)] : []
    const precioNormal = lleva.length ? Math.round(lleva[0].precio * cantidad) : null
    const precioConPromo = promo.precio ?? null
    return {
      ...base,
      oferta: `Llevando ${cantidad}, ${pesos(promo.precio ?? 0)}`,
      queLleva: lleva.length ? `${cantidad} ${lleva[0].nombre}` : 'Un producto que ya no está',
      lleva,
      precioNormal,
      precioConPromo,
      ahorro: precioNormal !== null && precioConPromo !== null ? Math.max(0, precioNormal - precioConPromo) : null,
      sePuedeAgregar: lleva.length > 0 && lleva[0].disponible && cantidad > 0,
    }
  }

  // Porcentaje: sobre cada unidad del producto.
  const lleva = promo.productoId ? [llevaDe(promo.productoId, 1)] : []
  const pct = promo.porcentaje ?? 0
  const precioNormal = lleva.length ? lleva[0].precio : null
  const precioConPromo = precioNormal !== null ? precioNormal - Math.round((precioNormal * pct) / 100) : null
  return {
    ...base,
    oferta: `${porcentajeEnTexto(pct)} de descuento`,
    queLleva: lleva.length ? lleva[0].nombre : 'Un producto que ya no está',
    lleva,
    precioNormal,
    precioConPromo,
    ahorro: precioNormal !== null && precioConPromo !== null ? precioNormal - precioConPromo : null,
    sePuedeAgregar: lleva.length > 0 && lleva[0].disponible,
  }
}

/**
 * LO QUE FALTA EN LA CUENTA PARA COMPLETAR LA PROMO UNA VEZ MÁS. Si ya hay
 * parte del combo (pasaron la marraqueta con la pistola), se agrega solo lo
 * que falta; si el combo ya está completo, se agrega otro entero.
 *
 * - Combo: las unidades de cada producto que faltan para la próxima vez completa.
 * - Llevando N de un producto: lo que falta para el próximo grupo de N.
 * - Porcentaje: una unidad.
 * - De una categoría: nada; se elige qué producto llevar.
 */
export function loQueFaltaParaLaPromo(
  promo: Pick<Promocion, 'tipo' | 'items' | 'productoId' | 'categoria' | 'cantidad'>,
  cuenta: ReadonlyArray<{ productoId: string | null; cantidad: number }>,
): Array<{ productoId: string; cantidad: number }> {
  const hay = (productoId: string) => cuenta.filter((r) => r.productoId === productoId).reduce((s, r) => s + Math.max(0, r.cantidad), 0)

  if (promo.tipo === 'combo') {
    if (promo.items.length === 0) return []
    const veces = Math.min(...promo.items.map((i) => (i.cantidad > 0 ? Math.floor(hay(i.productoId) / i.cantidad) : 0)))
    return promo.items
      .map((i) => ({ productoId: i.productoId, cantidad: Math.max(0, i.cantidad * (veces + 1) - hay(i.productoId)) }))
      .filter((x) => x.cantidad > 0)
  }
  if (promo.tipo === 'llevando') {
    const n = promo.cantidad ?? 0
    if (promo.categoria || !promo.productoId || n <= 0) return []
    const resto = Math.floor(hay(promo.productoId)) % n
    return [{ productoId: promo.productoId, cantidad: resto === 0 ? n : n - resto }]
  }
  if (!promo.productoId) return []
  return [{ productoId: promo.productoId, cantidad: 1 }]
}

/**
 * CUÁNTO VA REBAJANDO CADA PROMO EN LA CUENTA DE AHORA, por su nombre (las
 * rebajas del carrito traen el nombre de la promo que las dio). Para marcar en
 * la lista las que ya se están aplicando.
 */
export function rebajaPorPromo(rebajas: readonly RebajaAplicada[]): Map<string, number> {
  const porNombre = new Map<string, number>()
  for (const r of rebajas) porNombre.set(r.nombre, (porNombre.get(r.nombre) ?? 0) + r.descuento)
  return porNombre
}

/** En la lista van primero los combos (para eso es el botón), después el resto, cada grupo por nombre. */
export function ordenarPromos<P extends Pick<Promocion, 'tipo' | 'nombre'>>(promos: readonly P[]): P[] {
  const orden = { combo: 0, llevando: 1, porcentaje: 2 } as const
  return [...promos].sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.nombre.localeCompare(b.nombre, 'es'))
}
