import { RespuestaConError } from '../api/errores'
import type { CrearVentaInput } from '../api/ventas'

/**
 * FACTURAR UNA GUÍA NO SALE DOBLE (revisión del 28-11-2026, #56).
 *
 * Facturar son tres pasos: crear la venta, emitirla y marcar la guía como
 * facturada. Antes iban sin clave de intento: si fallaba el tercero, la guía
 * seguía "por facturar", y el reintento creaba y emitía OTRA factura al mismo
 * cliente.
 *
 * Ahora:
 * - la venta va con la clave del intento, así el reintento de la misma venta
 *   (la respuesta que se perdió) recupera la que ya existe;
 * - el reintento retoma desde el paso que falló: si la venta ya se creó, no se
 *   vuelve a crear; emitirla de nuevo devuelve la misma;
 * - y si la guía ya tenía su venta (otra pestaña, una recarga), el servidor la
 *   rechaza con el id de la que existe, y se termina esa.
 */

/** El código con que el servidor dice que la guía ya tiene su venta. */
export const LA_GUIA_YA_TIENE_VENTA = 'LA_GUIA_YA_TIENE_VENTA'

/** El id de la venta que ya factura la guía, si el error es ese rechazo. Si no, `null`. */
export function ventaQueYaFacturaLaGuia(error: unknown): string | null {
  if (!(error instanceof RespuestaConError) || error.codigo !== LA_GUIA_YA_TIENE_VENTA) return null
  const id = error.cuerpo?.ventaId
  return typeof id === 'string' && id !== '' ? id : null
}

export interface PasosParaFacturar {
  crearVenta: (venta: CrearVentaInput) => Promise<{ id: string }>
  emitirVenta: (ventaId: string) => Promise<unknown>
  marcarGuia: (remitoId: string, ventaId: string) => Promise<unknown>
}

export interface IntentoDeFacturar {
  remitoId: string
  venta: CrearVentaInput
  /** La clave del intento: una por vez que se abre el cuadro de facturar. */
  clave: string
  /** La venta que ya se creó en un intento anterior que falló después, o `null`. */
  ventaYaCreada: string | null
  /** Se llama apenas hay venta, para que el reintento no la vuelva a crear. */
  alTenerVenta: (ventaId: string) => void
}

/** Los tres pasos, retomando desde donde quedó. Devuelve la venta y si era una que ya existía. */
export async function facturarGuia(
  pasos: PasosParaFacturar,
  intento: IntentoDeFacturar,
): Promise<{ ventaId: string; retomada: boolean }> {
  let ventaId = intento.ventaYaCreada
  let retomada = ventaId !== null
  if (ventaId === null) {
    try {
      const creada = await pasos.crearVenta({ ...intento.venta, claveIdempotencia: intento.clave })
      ventaId = creada.id
    } catch (e) {
      const existente = ventaQueYaFacturaLaGuia(e)
      if (existente === null) throw e
      ventaId = existente
      retomada = true
    }
    intento.alTenerVenta(ventaId)
  }
  // Emitir la que ya tiene número devuelve ese número: no saca otra.
  await pasos.emitirVenta(ventaId)
  await pasos.marcarGuia(intento.remitoId, ventaId)
  return { ventaId, retomada }
}
