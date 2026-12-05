import { detalleDelError } from '../api/error-con-detalle'
import { leerCantidad, leerPesos } from './numero-escrito'
import type { RenglonEscrito } from './encargo'

/**
 * EL PRECIO DEL ENCARGO PASA POR EL TOPE DEL DESCUENTO (hallazgo H5 del
 * 03-12-2026). En Vender, cobrar a $1 lo que vale $10.000 pide la clave de un
 * administrador; como encargo se tomaba sin preguntar y el retiro sacaba la
 * boleta por $1. Ahora el servidor compara cada renglón con la lista del
 * cliente al tomar y al corregir el encargo, y más allá del tope contesta 409
 * `DESCUENTO_SIN_AUTORIZAR`. La pantalla pide ahí la clave, con el mismo
 * `POST /mostrador/autorizar-descuento` que usa Vender, y reenvía lo mismo con
 * la autorización.
 *
 * El % NO se calcula como en Vender. Allá el descuento está escrito en pesos
 * sobre el precio del renglón; en el encargo la rebaja está escondida en el
 * precio, y lo que vale "de lista" lo sabe el servidor (precio del cliente,
 * escalón, presentación), no la pantalla. Por eso el % es el que dice el 409
 * ("El descuento de 99,9% pasa el tope de 20%"), que es justo el que el
 * servidor va a exigir. Si el mensaje no trae el número, se usa la cuenta con
 * el precio del catálogo que ve la pantalla.
 */

/** El código con que el servidor rechaza un precio bajo la lista más allá del tope. */
export const CODIGO_DESCUENTO_SIN_AUTORIZAR = 'DESCUENTO_SIN_AUTORIZAR'

/** Un número como lo escribe `toLocaleString('es-CL')`: "33,3", "1.000,5". */
function numeroChileno(texto: string): number | null {
  const n = Number(texto.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** El % que pide el servidor, leído de su mensaje. `null` si no lo trae. */
export function porcentajeDelMensaje(mensaje: string): number | null {
  const m = /descuento de ([\d.,]+)\s*%/i.exec(mensaje)
  return m === null ? null : numeroChileno(m[1])
}

/** ¿El servidor rechazó el encargo porque un precio pasa el tope sin la clave? */
export function esDescuentoSinAutorizar(err: unknown): boolean {
  return detalleDelError(err).codigo === CODIGO_DESCUENTO_SIN_AUTORIZAR
}

/** Cuánto bajo el precio del catálogo quedó cada renglón, en pesos y en %. */
function rebajasContraElCatalogo(
  renglones: readonly RenglonEscrito[],
  precioDeCatalogo: (productoId: string) => number | undefined,
): Array<{ descripcion: string; pesos: number; porcentaje: number }> {
  const rebajas: Array<{ descripcion: string; pesos: number; porcentaje: number }> = []
  for (const r of renglones) {
    if (r.productoId === '') continue
    const lista = precioDeCatalogo(r.productoId)
    const precio = leerPesos(r.precioUnitario) ?? 0
    const cantidad = leerCantidad(r.cantidad) ?? 0
    if (lista === undefined || !(lista > 0) || precio >= lista || cantidad <= 0) continue
    rebajas.push({
      descripcion: r.descripcion.trim(),
      pesos: Math.round((lista - precio) * cantidad),
      porcentaje: Math.round(((lista - precio) / lista) * 1000) / 10,
    })
  }
  return rebajas
}

/**
 * LO QUE SE LE MANDA A `autorizar-descuento` por un encargo que el servidor
 * rechazó con `err`. `null` si el rechazo no es por el tope.
 *
 * - `porcentaje`: el del mensaje del 409 (o, si no viene, el mayor contra el
 *   catálogo). Es el que el servidor revisa contra la autorización.
 * - `monto`: lo que suman las rebajas contra el catálogo, en pesos. Es para
 *   la bitácora; si el precio del cliente es otro, puede no calzar exacto.
 * - `sobre`: "Encargo: " y los renglones bajo el catálogo (o todos, si la
 *   pantalla no ve cuál es).
 */
export function autorizacionQuePideElEncargo(
  err: unknown,
  renglones: readonly RenglonEscrito[],
  precioDeCatalogo: (productoId: string) => number | undefined,
): { porcentaje: number; monto: number; sobre: string } | null {
  if (!esDescuentoSinAutorizar(err)) return null
  const rebajas = rebajasContraElCatalogo(renglones, precioDeCatalogo)
  const delMensaje = err instanceof Error ? porcentajeDelMensaje(err.message) : null
  const porcentaje = Math.min(100, delMensaje ?? Math.max(0, ...rebajas.map((x) => x.porcentaje)))
  if (!(porcentaje > 0)) return null
  const nombres = (rebajas.length > 0 ? rebajas.map((x) => x.descripcion) : renglones.map((r) => r.descripcion.trim()))
    .filter((d) => d !== '')
  return {
    porcentaje,
    monto: rebajas.reduce((suma, x) => suma + x.pesos, 0),
    sobre: `Encargo: ${nombres.join(', ')}`.slice(0, 200),
  }
}
