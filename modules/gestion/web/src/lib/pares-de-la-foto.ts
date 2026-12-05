import type { RenglonLeido } from '../api/proveedores'
import { hayQueMirar } from './fotos-de-facturas'

/**
 * EMPAREJAR EL PAPEL CON TUS PRODUCTOS (la 4E, elegida el 11-11-2026).
 *
 * En la factura leída de una foto, cada renglón del papel va a la izquierda y
 * el producto donde entra, a la derecha, unidos por una línea: llena si ya está
 * claro, punteada si hay que mirarlo. Acá vive lo que se puede probar sin
 * pantalla: en qué estado está cada par, qué productos sugerir y con qué nombre
 * se crea uno nuevo.
 */

/** Lo elegido para un renglón, lo mínimo que esto necesita saber. */
export interface EleccionDelPar {
  productoId?: string
  omitir?: boolean
}

/**
 * - `seguro`: tiene producto y ya no hay que mirarlo (se reconoció por código,
 *   por tu SKU o porque se recuerda; o la persona lo eligió).
 * - `mirar`: tiene un producto propuesto por parecido: hay que confirmarlo.
 * - `falta`: no tiene producto.
 * - `fuera`: no es mercadería (flete, servicio).
 */
export type EstadoDelPar = 'seguro' | 'mirar' | 'falta' | 'fuera'

export function estadoDelPar(
  renglon: RenglonLeido,
  eleccion: EleccionDelPar | undefined,
  confirmado: boolean,
): EstadoDelPar {
  if (eleccion?.omitir) return 'fuera'
  if (!eleccion?.productoId) return 'falta'
  if (confirmado) return 'seguro'
  // Lo que eligió la persona, distinto de lo propuesto, ya está mirado.
  if (eleccion.productoId !== renglon.propuesta?.productoId) return 'seguro'
  return hayQueMirar(renglon) ? 'mirar' : 'seguro'
}

/** Cuántos están listos: claros o fuera. Lo que se cuenta en "5 de 7 listos". */
export function cuantosListos(estados: readonly EstadoDelPar[]): number {
  return estados.filter((e) => e === 'seguro' || e === 'fuera').length
}

/** El primero que falta mirar después de `desde`, dando la vuelta; null si no queda. */
export function siguientePorMirar(estados: readonly EstadoDelPar[], desde: number): number | null {
  for (let paso = 1; paso <= estados.length; paso += 1) {
    const i = (desde + paso) % estados.length
    if (estados[i] === 'mirar' || estados[i] === 'falta') return i
  }
  return null
}

const SIN_TILDES = /[̀-ͯ]/g

/**
 * Las palabras de un nombre para comparar: sin tildes ni mayúsculas, con los
 * números despegados de su unidad ("3LT" es "3" y "lt", "470CC" es "470" y
 * "cc"), sin las palabras de una letra.
 */
export function palabrasParaComparar(nombre: string): string[] {
  return nombre
    .normalize('NFD')
    .replace(SIN_TILDES, '')
    .toLowerCase()
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 || /\d/.test(p))
}

/**
 * HASTA TRES PRODUCTOS PARECIDOS AL NOMBRE DEL PAPEL, el más parecido primero.
 * Cuenta cuántas palabras del papel aparecen en el nombre del producto (una
 * palabra calza si una empieza con la otra: "min" con "mineral"). Pide que
 * calcen al menos la mitad, para no sugerir cualquier cosa.
 */
export function parecidos<T extends { id: string; nombre: string }>(
  nombreDelPapel: string,
  productos: readonly T[],
  tope = 3,
): T[] {
  const delPapel = [...new Set(palabrasParaComparar(nombreDelPapel))]
  if (delPapel.length === 0) return []
  const minimo = Math.max(1, Math.ceil(delPapel.length / 2))
  const puntuados: { producto: T; puntos: number }[] = []
  // Un número calza solo entero (3 no es 35); una palabra, si una empieza con la otra.
  const calza = (p: string, s: string) =>
    /^\d+$/.test(p) || /^\d+$/.test(s) ? p === s : s.startsWith(p) || p.startsWith(s)
  // Y tiene que calzar al menos una palabra de verdad: "3" y "lt" solos no dicen qué producto es.
  const deVerdad = (p: string) => p.length >= 3 && !/^\d+$/.test(p)
  for (const producto of productos) {
    const suyas = palabrasParaComparar(producto.nombre)
    const calzan = delPapel.filter((p) => suyas.some((s) => calza(p, s)))
    if (calzan.length >= minimo && calzan.some(deVerdad)) puntuados.push({ producto, puntos: calzan.length })
  }
  return puntuados
    .sort((a, b) => b.puntos - a.puntos || a.producto.nombre.localeCompare(b.producto.nombre, 'es'))
    .slice(0, tope)
    .map((p) => p.producto)
}

/** El nombre con que nace el producto nuevo: el del papel, sin gritar. */
export function nombreParaCrear(nombreDelPapel: string): string {
  const limpio = nombreDelPapel.trim().replace(/\s+/g, ' ').toLowerCase()
  return limpio.charAt(0).toUpperCase() + limpio.slice(1)
}

/** El costo por unidad con IVA, para tenerlo a la vista al poner el precio de venta. */
export function costoConIva(precioUnitarioNeto: number, exento: boolean): number {
  return Math.round(exento ? precioUnitarioNeto : precioUnitarioNeto * 1.19)
}
