import { detalleDelError } from '../api/error-con-detalle'
import { clp } from './format'
import { margenSobreElCosto } from './que-deja'

/**
 * UN CERO DE MÁS NO SE GUARDA SIN PREGUNTAR.
 *
 * En la auditoría del 03-11 un "Pan amasado" por kilo quedó en $22.900 en vez
 * de $2.290, con el margen en "1183%" pintado de verde. Al corregirlo, lo
 * escrito se pegó detrás del monto viejo y quedó en $229.002.290, guardado con
 * Enter. El primer cliente paga eso por un pan, o la boleta sale por millones
 * ante el SII.
 *
 * Así que antes de guardar se mira si el precio está fuera de rango, y si lo
 * está se pregunta con los números a la vista. La regla es la MISMA del
 * servidor (que contesta 409 `PRECIO_FUERA_DE_RANGO` si se la salta alguien):
 * si acá fuera distinta, la pantalla preguntaría por precios que el servidor
 * acepta, o el servidor frenaría precios que la pantalla dejó pasar sin decir
 * nada.
 *
 * 1. Con un precio anterior, más de 3 veces ese precio, o menos de un tercio.
 * 2. Si no, con costo, un margen sobre el costo (sin IVA) de más de 300 %.
 * 3. Un precio en cero o igual al de antes nunca: no hay nada nuevo que revisar.
 */

/** Cuántas veces el precio de antes ya huele a un cero de más (o de menos). */
export const VECES_EL_PRECIO_DE_ANTES = 3

/** Sobre esto, el margen se lee como un error de tipeo y no como buen negocio. */
export const MARGEN_MUY_ALTO = 300

export type MotivoDelPrecioFueraDeRango = 'mucho-mas-que-antes' | 'mucho-menos-que-antes' | 'margen-muy-alto'

export interface PrecioARevisar {
  /** Lo que se va a guardar, IVA incluido. */
  precioNuevo: number
  /** El que tenía; `null` en un producto nuevo. */
  precioAnterior: number | null
  /** El costo neto que va a quedar; `null` si no hay. */
  costo: number | null
  /** `'0'` exento: el margen no le descuenta IVA. */
  tasaIva: string
}

export function motivoDelPrecioFueraDeRango(p: PrecioARevisar): MotivoDelPrecioFueraDeRango | null {
  if (p.precioNuevo === 0 || p.precioNuevo === p.precioAnterior) return null
  if (p.precioAnterior !== null && p.precioAnterior > 0) {
    if (p.precioNuevo > VECES_EL_PRECIO_DE_ANTES * p.precioAnterior) return 'mucho-mas-que-antes'
    if (p.precioNuevo * VECES_EL_PRECIO_DE_ANTES < p.precioAnterior) return 'mucho-menos-que-antes'
  }
  if (p.costo !== null && p.costo > 0) {
    const pct = margenSobreElCosto({ precio: p.precioNuevo, costo: p.costo, tasaIva: p.tasaIva })
    if (pct !== null && pct > MARGEN_MUY_ALTO) return 'margen-muy-alto'
  }
  return null
}

/** Lo que hace falta para preguntar: los números y por qué. */
export interface PrecioPorConfirmar extends PrecioARevisar {
  motivo: MotivoDelPrecioFueraDeRango
}

/** El precio por confirmar, o `null` si se puede guardar sin preguntar. */
export function precioPorConfirmar(p: PrecioARevisar): PrecioPorConfirmar | null {
  const motivo = motivoDelPrecioFueraDeRango(p)
  return motivo === null ? null : { ...p, motivo }
}

const MOTIVOS: readonly string[] = ['mucho-mas-que-antes', 'mucho-menos-que-antes', 'margen-muy-alto']

const numeroOVacio = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * EL SERVIDOR TAMBIÉN PREGUNTA. Si la pantalla dejó pasar el precio (otra regla
 * en otra versión, otro camino), el servidor contesta 409
 * `PRECIO_FUERA_DE_RANGO` con sus números, y la pantalla hace la misma
 * pregunta con ESOS números. Cualquier otro error devuelve `null` y se muestra
 * como siempre.
 *
 * `tasaIva` la pone la pantalla: el servidor no la manda y hace falta para
 * decir el margen.
 */
export function precioPorConfirmarDelServidor(e: unknown, tasaIva: string): PrecioPorConfirmar | null {
  const { status, codigo } = detalleDelError(e)
  if (status !== 409 || codigo !== 'PRECIO_FUERA_DE_RANGO') return null
  const cuerpo = (e as { cuerpo?: Record<string, unknown> | null }).cuerpo ?? null
  const precioNuevo = numeroOVacio(cuerpo?.precioNuevo)
  const motivo = cuerpo?.motivo
  if (precioNuevo === null || typeof motivo !== 'string' || !MOTIVOS.includes(motivo)) return null
  return {
    precioNuevo,
    precioAnterior: numeroOVacio(cuerpo?.precioAnterior),
    costo: numeroOVacio(cuerpo?.costo),
    tasaIva,
    motivo: motivo as MotivoDelPrecioFueraDeRango,
  }
}

/**
 * LA PREGUNTA, CON LOS NÚMEROS. "¿$229.002.290? Antes era $22.900." se entiende
 * de un vistazo: el que lo lee ve el cero de más sin hacer cuentas.
 */
export function laPreguntaDelPrecio(p: PrecioPorConfirmar): string {
  const nuevo = `¿${clp(p.precioNuevo)}?`
  if (p.motivo !== 'margen-muy-alto' && p.precioAnterior !== null) {
    return `${nuevo} Antes era ${clp(p.precioAnterior)}.`
  }
  const pct =
    p.costo !== null ? margenSobreElCosto({ precio: p.precioNuevo, costo: p.costo, tasaIva: p.tasaIva }) : null
  if (p.costo === null || pct === null) return `${nuevo} Es un precio muy alto para este producto.`
  return `${nuevo} Con un costo de ${clp(p.costo)}, el margen queda en ${pct}%.`
}
