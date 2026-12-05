import type { Presentacion } from '../api/productos'
import { formasDelCodigo } from './codigo-barras'
import { renglonEnUnidadAlternativa } from './unidades'
import { leerCantidad } from './numero-escrito'

/**
 * LA LATA, EL SIX-PACK Y LA CAJA EN UN SOLO PRODUCTO.
 *
 * Cada presentación dice a cuánto de la unidad base equivale (6 latas, 24
 * latas, 0,25 kg la palta), a qué precio se vende y con qué código la encuentra
 * la pistola. El stock se lleva siempre en la unidad base: el renglón que se
 * cobra va en latas, aunque el cliente vea "Six-pack".
 *
 * Un servidor de antes no manda la lista: se toma como ninguna, y el mostrador
 * sigue con la segunda unidad de siempre.
 */

/** Las presentaciones del producto, o ninguna. */
export function presentacionesDe(p: { presentaciones?: Presentacion[] | null }): Presentacion[] {
  return p.presentaciones ?? []
}

/** Las que se ofrecen en el mostrador. */
export function presentacionesParaVender(p: { presentaciones?: Presentacion[] | null }): Presentacion[] {
  return presentacionesDe(p).filter((x) => x.paraVender)
}

/** Las que se ofrecen al anotar una compra. */
export function presentacionesParaComprar(p: { presentaciones?: Presentacion[] | null }): Presentacion[] {
  return presentacionesDe(p).filter((x) => x.paraComprar)
}

/** Todos los códigos de sus presentaciones, con su gemelo de 12 o 13 dígitos. */
export function codigosDePresentaciones(p: { presentaciones?: Presentacion[] | null }): string[] {
  return presentacionesDe(p).flatMap((x) => x.codigos.flatMap(formasDelCodigo))
}

/**
 * EL PRODUCTO Y LA PRESENTACIÓN QUE TIENEN ESE CÓDIGO, o `null`.
 *
 * La pistola lee el código del six-pack: es ESE six-pack del producto, no una
 * lata. Compara con las mismas formas que el mostrador (ver `formasDelCodigo`).
 */
export function presentacionDelCodigo<P extends { presentaciones?: Presentacion[] | null }>(
  productos: readonly P[],
  codigo: string,
): { producto: P; presentacion: Presentacion } | null {
  const buscado = formasDelCodigo(codigo)
  if (buscado[0] === '') return null
  for (const producto of productos) {
    for (const presentacion of presentacionesDe(producto)) {
      if (presentacion.codigos.some((c) => formasDelCodigo(c).some((f) => buscado.includes(f)))) {
        return { producto, presentacion }
      }
    }
  }
  return null
}

/** "Cristal lata 470 (Six-pack)" o "Cristal lata 470 (2 Six-pack)": lo que ve el cliente. */
export function descripcionConPresentacion(nombre: string, presentacion: string, cuantas: number): string {
  return cuantas === 1 ? `${nombre} (${presentacion})` : `${nombre} (${String(cuantas).replace('.', ',')} ${presentacion})`
}

export interface RenglonDePresentacion {
  /** En la unidad BASE: un six-pack son 6 latas. */
  cantidad: number
  /** Precio por unidad base, redondeado hacia arriba. */
  precio: number
  /** Lo que sobró del redondeo, para que el total quede exacto. */
  descuento: number
  descripcion: string
}

/**
 * EL RENGLÓN DE UNA PRESENTACIÓN: dos six-packs a $6.500 son 12 latas y
 * $13.000 justos. Es la misma cuenta que la segunda unidad y que el servidor
 * (`renglonDePresentacion` del catálogo): el unitario hacia arriba y la
 * diferencia al descuento, que nunca queda negativo.
 */
export function renglonDePresentacion(
  nombreDelProducto: string,
  presentacion: Pick<Presentacion, 'nombre' | 'equivalencia' | 'precioDeVenta'>,
  cuantas: number,
): RenglonDePresentacion {
  const r = renglonEnUnidadAlternativa(cuantas, presentacion.precioDeVenta, presentacion.equivalencia)
  return {
    cantidad: Math.round(r.cantidad * 1000) / 1000,
    precio: r.precio,
    descuento: r.descuento,
    descripcion: descripcionConPresentacion(nombreDelProducto, presentacion.nombre, cuantas),
  }
}

/**
 * Cuántas presentaciones son esa cantidad en unidades base, al cambiarla con
 * el − y el + del renglón (que suman de a una presentación). Nunca menos de una.
 */
export function cuantasPresentaciones(cantidadBase: number, equivalencia: number): number {
  if (!(equivalencia > 0)) return 1
  return Math.max(1, Math.round(cantidadBase / equivalencia))
}

// ---------- La ficha ----------

/** Una fila de la ficha, tal cual está en los campos. */
export interface FilaDePresentacion {
  id: string | null
  nombre: string
  /** Cuánto trae, como se escribió ("6", "0,25"). */
  equivalencia: string
  /** El precio, en pesos como texto. Vacío = el precio base por lo que trae. */
  precio: string
  codigo: string
  paraVender: boolean
  paraComprar: boolean
}

export function filaDesdePresentacion(p: Presentacion): FilaDePresentacion {
  return {
    id: p.id,
    nombre: p.nombre,
    equivalencia: String(p.equivalencia).replace('.', ','),
    precio: p.precio === null ? '' : String(p.precio),
    codigo: p.codigo ?? '',
    paraVender: p.paraVender,
    paraComprar: p.paraComprar,
  }
}

export const FILA_NUEVA: FilaDePresentacion = {
  id: null,
  nombre: '',
  equivalencia: '',
  precio: '',
  codigo: '',
  paraVender: true,
  paraComprar: false,
}

/**
 * CUÁNTAS TRAE, COMO SE LEE EN EL RESTO DEL SISTEMA (`leerCantidad`): "0,25" y
 * "0.25" son lo mismo, la coma siempre es decimal, y "1.000" son mil y no uno
 * (revisión del 24-10: la caja de 1.000 quedaba con equivalencia 1). `NaN`
 * cuando no se entiende.
 */
export function numeroEscrito(texto: string): number {
  return leerCantidad(texto, { porUnidad: true }) ?? Number.NaN
}

/**
 * Lo que la ficha manda al servidor, o el problema dicho en palabras. Las filas
 * totalmente vacías se ignoran: es el "+ Otra" que se tocó sin querer.
 */
export function presentacionesParaGuardar(
  filas: readonly FilaDePresentacion[],
):
  | {
      ok: true
      presentaciones: Array<{
        id: string | null
        nombre: string
        equivalencia: number
        precio: number | null
        codigo: string | null
        paraVender: boolean
        paraComprar: boolean
      }>
    }
  | { ok: false; problema: string } {
  const presentaciones = []
  for (const fila of filas) {
    const vacia = fila.nombre.trim() === '' && fila.equivalencia.trim() === '' && fila.precio.trim() === '' && fila.codigo.trim() === ''
    if (vacia && fila.id === null) continue
    const nombre = fila.nombre.trim()
    if (nombre === '') return { ok: false, problema: 'A una presentación le falta el nombre, como "Six-pack" o "Caja".' }
    const equivalencia = numeroEscrito(fila.equivalencia)
    if (!Number.isFinite(equivalencia) || equivalencia <= 0) {
      return { ok: false, problema: `Escribe cuánto trae "${nombre}", con un número mayor que cero.` }
    }
    const precioTexto = fila.precio.trim()
    const precio = precioTexto === '' ? null : Math.round(Number(precioTexto.replace(/\./g, '')))
    if (precio !== null && (!Number.isFinite(precio) || precio < 0)) {
      return { ok: false, problema: `El precio de "${nombre}" no se entiende.` }
    }
    if (!fila.paraVender && !fila.paraComprar) {
      return { ok: false, problema: `Marca si "${nombre}" sirve para vender, para comprar o para las dos.` }
    }
    presentaciones.push({
      id: fila.id,
      nombre,
      equivalencia,
      precio,
      codigo: fila.codigo.trim() === '' ? null : fila.codigo.trim(),
      paraVender: fila.paraVender,
      paraComprar: fila.paraComprar,
    })
  }
  return { ok: true, presentaciones }
}

/** ¿Cambió algo respecto de lo guardado? Si no, la ficha no llama al servidor. */
export function cambiaronLasPresentaciones(
  guardadas: readonly Presentacion[],
  nuevas: ReadonlyArray<{ id: string | null; nombre: string; equivalencia: number; precio: number | null; codigo: string | null; paraVender: boolean; paraComprar: boolean }>,
): boolean {
  if (guardadas.length !== nuevas.length) return true
  return nuevas.some((n, i) => {
    const g = guardadas[i]
    return (
      n.id !== g.id ||
      n.nombre !== g.nombre ||
      n.equivalencia !== g.equivalencia ||
      n.precio !== g.precio ||
      n.codigo !== (g.codigo ?? null) ||
      n.paraVender !== g.paraVender ||
      n.paraComprar !== g.paraComprar
    )
  })
}
