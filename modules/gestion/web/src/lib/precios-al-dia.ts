import { clp } from './format'
import { precioPorCantidad } from './precios'

/**
 * LOS PRECIOS DE LA CUENTA, AL DÍA CON EL CATÁLOGO.
 *
 * Vender queda abierto todo el día. Si el dueño sube la leche desde otro equipo,
 * la tablet la seguía cobrando al precio de la mañana hasta que alguien
 * recargaba, y un producto desactivado se seguía vendiendo. El catálogo ahora se
 * vuelve a pedir (ver `useRefrescar`), y lo que ya estaba en la cuenta se revisa
 * contra el catálogo nuevo.
 *
 * SOLO SE CORRIGE EL PRECIO QUE VENÍA DE LA LISTA. Un renglón cuyo precio era
 * el de lista (o el del escalón mayorista) del catálogo anterior pasa al de
 * ahora. Si era otro (el de la etiqueta de la balanza, el precio especial del
 * cliente, uno puesto a mano) no se toca: ese precio no lo decide el catálogo.
 *
 * Y NUNCA EN SILENCIO: lo que cambió se dice, y antes de cobrar se frena ese
 * cobro para que el cajero vea el total nuevo antes de pedir la plata.
 */

export interface ProductoDeLista {
  id: string
  nombre: string
  precio: number
  activo: boolean
  escalonesDePrecio?: Array<{ desde: number; precio: number }>
}

export interface RenglonDeCuenta {
  productoId: string | null
  descripcion: string
  precio: number
  cantidad: number
  descuento: number
}

export interface CambioDePrecio {
  descripcion: string
  antes: number
  ahora: number
}

export interface PreciosAlDia<R> {
  /** La cuenta con los precios nuevos (los mismos renglones si nada cambió). */
  renglones: R[]
  cambios: CambioDePrecio[]
  /** Lo que ya no se vende: desactivado o borrado del catálogo. */
  fueraDeVenta: string[]
}

/**
 * Antes de cobrar, el catálogo se vuelve a pedir si tiene más de un minuto. Con
 * fila, las ventas van seguidas y se pide a lo más una vez por minuto.
 */
export const RELEER_CATALOGO_ANTES_DE_COBRAR_MS = 60_000

const deLista = (p: ProductoDeLista, cantidad: number) => precioPorCantidad(p.escalonesDePrecio, cantidad) ?? p.precio

export function preciosAlDia<R extends RenglonDeCuenta>(
  antes: ProductoDeLista[],
  ahora: ProductoDeLista[],
  renglones: R[],
): PreciosAlDia<R> {
  const viejos = new Map(antes.map((p) => [p.id, p]))
  const nuevos = new Map(ahora.map((p) => [p.id, p]))
  const cambios: CambioDePrecio[] = []
  const fueraDeVenta = new Set<string>()
  let cambio = false
  const corregidos = renglones.map((r) => {
    if (r.productoId === null) return r
    const nuevo = nuevos.get(r.productoId)
    if (nuevo === undefined || !nuevo.activo) {
      fueraDeVenta.add(r.descripcion)
      return r
    }
    const viejo = viejos.get(r.productoId)
    if (viejo === undefined || r.precio !== deLista(viejo, r.cantidad)) return r
    const precio = deLista(nuevo, r.cantidad)
    if (precio === r.precio) return r
    cambio = true
    cambios.push({ descripcion: r.descripcion, antes: r.precio, ahora: precio })
    return { ...r, precio, descuento: Math.min(r.descuento, precio * r.cantidad) }
  })
  return { renglones: cambio ? corregidos : renglones, cambios, fueraDeVenta: [...fueraDeVenta] }
}

/**
 * Lo que se le dice al cajero, o `null` si no hay nada que decir.
 * `alCobrar`: se frenó un cobro, así que se le pide cobrar de nuevo.
 */
export function avisoDePreciosAlDia(r: PreciosAlDia<unknown>, alCobrar: boolean): string | null {
  const partes: string[] = []
  if (r.cambios.length > 0) {
    const lista = r.cambios.map((c) => `${c.descripcion} ahora vale ${clp(c.ahora)} (antes ${clp(c.antes)})`).join('; ')
    partes.push(
      `Cambió el precio: ${lista}. ${alCobrar ? 'Revisa el total y cobra de nuevo.' : 'Ya está corregido en la cuenta.'}`,
    )
  }
  if (r.fueraDeVenta.length > 0) {
    const cuales = r.fueraDeVenta.join(', ')
    partes.push(
      r.fueraDeVenta.length === 1
        ? `${cuales} ya no está a la venta: quítalo de la cuenta para cobrar.`
        : `${cuales} ya no están a la venta: quítalos de la cuenta para cobrar.`,
    )
  }
  return partes.length > 0 ? partes.join(' ') : null
}
