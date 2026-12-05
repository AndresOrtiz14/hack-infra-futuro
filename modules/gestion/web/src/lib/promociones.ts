import type { Promocion } from '../api/promociones'

/**
 * ESPEJO DEL BACKEND, igual que `precios.ts`.
 *
 * Quien de verdad aplica las promociones es el servidor, al armar el documento
 * (`CatalogoPromocionAdapter`). Acá se repite el cálculo para UNA cosa: que el
 * cajero y el cliente vean la rebaja ANTES de cobrar. Si esto no existiera, el
 * mostrador diría $14.700, el sistema cobraría $12.000 y nadie entendería nada.
 *
 * Si las dos versiones se separan, manda el servidor: es el que emite el
 * documento. Cualquier cambio en la regla se hace en los dos lados, y el
 * archivo de pruebas de al lado tiene los mismos casos que el del dominio.
 */

/** Una línea del carrito, vista por el cálculo de promociones. */
export interface LineaDelCarrito {
  id: string
  productoId: string | null
  cantidad: number
  precio: number
  /** Rebaja escrita a mano por el cajero. */
  descuento: number
  /** Lo que sobra del redondeo del precio (el six-pack que no divide exacto). No es rebaja. */
  redondeo?: number
}

/**
 * Lo que vale de verdad cada unidad: el six-pack de $5.990 son 6 a $999 con $4
 * de redondeo, o sea $998,33 la lata. Igual que `precioRealPorUnidad` del
 * servidor: con $999, "6 por $5.000" dejaba el renglón en $4.996.
 */
function conPrecioReal<T extends LineaDelCarrito>(l: T): T {
  const redondeo = l.redondeo ?? 0
  if (redondeo <= 0 || !(l.cantidad > 0)) return l
  return { ...l, precio: (Math.round(l.precio * l.cantidad) - redondeo) / l.cantidad }
}

/** De qué categoría es cada producto, para las promos de una categoría entera. */
export type CategoriaDe = (productoId: string) => string | null | undefined

/** Mismo estante sin importar mayúsculas ni espacios, como el servidor. */
export function mismaCategoria(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? '').trim().toLocaleLowerCase('es')
  const y = (b ?? '').trim().toLocaleLowerCase('es')
  return x !== '' && x === y
}

/**
 * "CUALQUIER LATA, 3 POR $3.000" (24-10-2026), igual que `descuentosDeCategoria`
 * del servidor: se juntan las unidades de la categoría, entran los grupos
 * completos empezando por las más caras, y la rebaja se reparte a prorrata de
 * lo que cada línea puso en los grupos.
 */
export function descuentosDeCategoria(
  promocion: Promocion,
  lineas: ReadonlyArray<{ cantidad: number; precio: number }>,
): number[] {
  if (promocion.tipo !== 'llevando' || !promocion.categoria) return lineas.map(() => 0)
  return repartirGruposCompletos(promocion, lineas)
}

/**
 * LA PROMO DE UN PRODUCTO SOBRE TODOS SUS RENGLONES (#28 de la lista del
 * 29-11), igual que `descuentosDelProducto` del servidor: "llevando 12" mira
 * las unidades del producto en toda la cuenta, así dos six-packs (dos renglones
 * de 6) o el queso pesado dos veces suman. Se juntan como en las de categoría y
 * la rebaja se reparte entre los renglones. El porcentaje va renglón por
 * renglón. Con un solo renglón da lo mismo que `descuentoDePromocion`.
 */
export function descuentosDelProducto(
  promocion: Promocion,
  lineas: ReadonlyArray<{ cantidad: number; precio: number }>,
): number[] {
  if (!promocion.vigente || promocion.tipo === 'combo') return lineas.map(() => 0)
  if (promocion.tipo === 'porcentaje') return lineas.map((l) => descuentoDePromocion(promocion, l.cantidad, l.precio))
  return repartirGruposCompletos(promocion, lineas)
}

/** Los grupos completos de una promo "llevando" sobre varias líneas, las más caras primero, a prorrata. */
function repartirGruposCompletos(
  promocion: Promocion,
  lineas: ReadonlyArray<{ cantidad: number; precio: number }>,
): number[] {
  const ceros = lineas.map(() => 0)
  const porGrupo = promocion.cantidad ?? 0
  const precioDelGrupo = promocion.precio ?? 0
  if (porGrupo <= 0) return ceros
  const total = lineas.reduce((s, l) => s + Math.max(0, l.cantidad), 0)
  const grupos = Math.floor(total / porGrupo)
  if (grupos === 0) return ceros
  const orden = lineas
    .map((l, i) => ({ i, precio: l.precio, cantidad: Math.max(0, l.cantidad) }))
    .sort((a, b) => b.precio - a.precio || a.i - b.i)
  let faltan = grupos * porGrupo
  const valor = lineas.map(() => 0)
  for (const l of orden) {
    if (faltan <= 0) break
    const entran = Math.min(l.cantidad, faltan)
    valor[l.i] = Math.round(entran * l.precio)
    faltan -= entran
  }
  const valorTotal = valor.reduce((a, b) => a + b, 0)
  const descuento = Math.min(valorTotal, valorTotal - precioDelGrupo * grupos)
  if (descuento <= 0 || valorTotal <= 0) return ceros
  const conValor = valor.map((v, i) => ({ v, i })).filter((x) => x.v > 0)
  const partes = lineas.map(() => 0)
  let repartido = 0
  conValor.forEach(({ v, i }, k) => {
    const parte = k === conValor.length - 1 ? descuento - repartido : Math.round((descuento * v) / valorTotal)
    partes[i] = Math.max(0, Math.min(parte, v))
    repartido += partes[i]
  })
  return partes
}

/**
 * LA REBAJA DEL COMBO, RENGLÓN POR RENGLÓN, igual que `descuentosDelCombo` del
 * servidor (24-10-2026): al combo entran primero las unidades más baratas (a
 * igual precio, en el orden del carrito), así la rebaja no depende del orden
 * de los renglones, y se reparte a prorrata de lo que cada uno puso.
 */
export function descuentosDelCombo(
  promocion: Promocion,
  lineas: ReadonlyArray<{ productoId: string | null; cantidad: number; precio: number }>,
): number[] {
  const ceros = lineas.map(() => 0)
  if (promocion.tipo !== 'combo' || promocion.items.length === 0) return ceros
  const cantidadPorProducto = new Map<string, number>()
  for (const l of lineas) {
    if (l.productoId === null) continue
    cantidadPorProducto.set(l.productoId, (cantidadPorProducto.get(l.productoId) ?? 0) + Math.max(0, l.cantidad))
  }
  // Manda el producto que menos alcanza.
  let veces = Number.POSITIVE_INFINITY
  for (const item of promocion.items) {
    veces = Math.min(veces, Math.floor((cantidadPorProducto.get(item.productoId) ?? 0) / item.cantidad))
  }
  if (!Number.isFinite(veces) || veces <= 0) return ceros

  const valor = lineas.map(() => 0)
  for (const item of promocion.items) {
    let faltan = item.cantidad * veces
    const delProducto = lineas
      .map((l, i) => ({ i, precio: l.precio, cantidad: Math.max(0, l.cantidad), productoId: l.productoId }))
      .filter((l) => l.productoId === item.productoId)
      .sort((a, b) => a.precio - b.precio || a.i - b.i)
    for (const l of delProducto) {
      if (faltan <= 0) break
      const entran = Math.min(l.cantidad, faltan)
      valor[l.i] += Math.round(entran * l.precio)
      faltan -= entran
    }
  }
  const suelto = valor.reduce((a, b) => a + b, 0)
  const descuento = Math.min(suelto, suelto - (promocion.precio ?? 0) * veces)
  if (descuento <= 0 || suelto <= 0) return ceros
  const conValor = valor.map((v, i) => ({ v, i })).filter((x) => x.v > 0)
  const partes = lineas.map(() => 0)
  let repartido = 0
  conValor.forEach(({ v, i }, k) => {
    const parte = k === conValor.length - 1 ? descuento - repartido : Math.round((descuento * v) / suelto)
    partes[i] = Math.max(0, Math.min(parte, v))
    repartido += partes[i]
  })
  return partes
}

export interface RebajaAplicada {
  /** El id del renglón del carrito. */
  lineaId: string
  descuento: number
  nombre: string
}

export function descuentoDePromocion(
  promocion: Promocion,
  cantidad: number,
  precioUnitario: number,
): number {
  if (cantidad <= 0 || !promocion.vigente || promocion.tipo === 'combo') return 0
  const valorDeLaLinea = Math.round(precioUnitario * cantidad)
  let descuento = 0

  if (promocion.tipo === 'llevando') {
    const porGrupo = promocion.cantidad ?? 0
    const precioDelGrupo = promocion.precio ?? 0
    if (porGrupo <= 0) return 0
    // Solo los grupos COMPLETOS: llevar 2 de una promo de 3 no da nada, que es
    // exactamente lo que dice el cartel.
    const grupos = Math.floor(cantidad / porGrupo)
    if (grupos === 0) return 0
    descuento = Math.round(precioUnitario * porGrupo * grupos) - precioDelGrupo * grupos
  } else {
    descuento = Math.round((valorDeLaLinea * (promocion.porcentaje ?? 0)) / 100)
  }

  return Math.max(0, Math.min(descuento, valorDeLaLinea))
}

/**
 * Las rebajas de TODO el carrito.
 *
 * En el mismo orden que el servidor: primero los COMBOS y después las promos
 * por producto sobre lo que quedó sin rebaja. Va así porque el combo es la
 * oferta del cartel, la que el cliente pide por su nombre; si una promo por
 * cantidad se comiera las cervezas antes, el combo no se armaría.
 */
export function rebajasDelCarrito(
  promociones: Promocion[],
  lineas: LineaDelCarrito[],
  /** Sin esto, las promos de una categoría no se muestran (el servidor igual las cobra). */
  categoriaDe?: CategoriaDe,
): RebajaAplicada[] {
  const aplicables = lineas.filter((l) => l.productoId !== null && l.descuento <= 0).map(conPrecioReal)
  if (aplicables.length === 0 || promociones.length === 0) return []

  const rebajas: RebajaAplicada[] = []
  const tomadas = new Set<string>()

  // --- 1. Los combos, sobre el carrito entero ---
  // Con las unidades de cada renglón, las más baratas primero (ver
  // `descuentosDelCombo`): antes el precio lo ponía el último renglón.
  for (const promo of promociones.filter((p) => p.tipo === 'combo' && p.vigente)) {
    const partes = descuentosDelCombo(promo, aplicables)
    partes.forEach((parte, i) => {
      if (parte > 0) {
        rebajas.push({ lineaId: aplicables[i].id, descuento: parte, nombre: promo.nombre })
        tomadas.add(aplicables[i].id)
      }
    })
  }

  // --- 2. Las promos por producto, sobre lo que quedó libre ---
  // Con los renglones del MISMO producto juntos (#28), como el servidor: dos
  // six-packs, o el queso pesado dos veces, suman para "llevando 12".
  const libresPorProducto = new Map<string, typeof aplicables>()
  for (const linea of aplicables) {
    if (tomadas.has(linea.id)) continue
    const id = linea.productoId as string
    libresPorProducto.set(id, [...(libresPorProducto.get(id) ?? []), linea])
  }
  for (const [productoId, delProducto] of libresPorProducto) {
    let mejor: { partes: number[]; suma: number; nombre: string } | null = null
    for (const promo of promociones) {
      if (promo.tipo === 'combo' || promo.productoId !== productoId) continue
      const partes = descuentosDelProducto(promo, delProducto)
      const suma = partes.reduce((a, b) => a + b, 0)
      // La MEJOR y no la primera: que el comerciante haya dejado dos prendidas
      // es su problema, pero cobrarle de más al cliente por eso sería del
      // sistema.
      if (suma > 0 && (mejor === null || suma > mejor.suma)) mejor = { partes, suma, nombre: promo.nombre }
    }
    if (mejor === null) continue
    const elegida = mejor
    delProducto.forEach((linea, i) => {
      if (elegida.partes[i] > 0) {
        rebajas.push({ lineaId: linea.id, descuento: elegida.partes[i], nombre: elegida.nombre })
        tomadas.add(linea.id)
      }
    })
  }

  // --- 3. Las de una categoría entera, sobre lo que todavía quedó libre ---
  const deCategoria = promociones.filter((p) => p.tipo === 'llevando' && p.vigente && p.categoria)
  if (categoriaDe !== undefined && deCategoria.length > 0) {
    const libres = aplicables.filter((l) => !tomadas.has(l.id))
    const vistas = new Set<string>()
    for (const promo of deCategoria) {
      const clave = (promo.categoria ?? '').trim().toLocaleLowerCase('es')
      if (vistas.has(clave)) continue
      vistas.add(clave)
      const delEstante = libres.filter((l) => mismaCategoria(categoriaDe(l.productoId as string), promo.categoria))
      if (delEstante.length === 0) continue
      // Con dos de la misma categoría, la que más rebaja.
      let mejor: { partes: number[]; nombre: string; suma: number } | null = null
      for (const candidata of deCategoria.filter((p) => mismaCategoria(p.categoria, promo.categoria))) {
        const partes = descuentosDeCategoria(candidata, delEstante)
        const suma = partes.reduce((a, b) => a + b, 0)
        if (suma > 0 && (mejor === null || suma > mejor.suma)) mejor = { partes, nombre: candidata.nombre, suma }
      }
      if (mejor === null) continue
      const elegida = mejor
      delEstante.forEach((linea, i) => {
        tomadas.add(linea.id)
        if (elegida.partes[i] > 0) rebajas.push({ lineaId: linea.id, descuento: elegida.partes[i], nombre: elegida.nombre })
      })
    }
  }

  return rebajas
}

/**
 * LA PROMO QUE EL DESCUENTO A MANO DEJÓ SIN EFECTO, por renglón.
 *
 * Un renglón entra en una sola rebaja: si el cajero le pone un descuento a
 * mano, la promo de ese renglón deja de aplicarse (aquí y en el servidor). Eso
 * no se veía: el cajero ponía $100 de descuento sobre un "llevando 3, $1.000"
 * que ya rebajaba $200, y el cliente terminaba pagando más que sin tocar nada.
 * Esto dice, para cada renglón con descuento a mano, qué promo le tocaba y
 * cuánto rebajaba, para avisarlo en pantalla.
 */
export function promosQueReemplazaElDescuento(
  promociones: Promocion[],
  lineas: LineaDelCarrito[],
  categoriaDe?: CategoriaDe,
): Map<string, { nombre: string; descuento: number }> {
  const reemplazadas = new Map<string, { nombre: string; descuento: number }>()
  const aMano = new Set(lineas.filter((l) => l.descuento > 0).map((l) => l.id))
  if (aMano.size === 0 || promociones.length === 0) return reemplazadas
  const sinDescuentos = lineas.map((l) => ({ ...l, descuento: 0 }))
  for (const rebaja of rebajasDelCarrito(promociones, sinDescuentos, categoriaDe)) {
    if (!aMano.has(rebaja.lineaId)) continue
    const previa = reemplazadas.get(rebaja.lineaId)
    reemplazadas.set(rebaja.lineaId, { nombre: rebaja.nombre, descuento: (previa?.descuento ?? 0) + rebaja.descuento })
  }
  return reemplazadas
}
