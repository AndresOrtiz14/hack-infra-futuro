import { detalleDelError } from '../api/error-con-detalle'
import { clp } from './format'
import { avisarQueCambioLaBandeja } from './ventas-sin-cobro'

/**
 * EL SERVIDOR FRENA EL CIERRE CON VENTAS DEL TURNO SIN COBRO (02-12-2026).
 *
 * El freno de la pantalla (`frenoDelCierre`, con la bandeja al día) sigue
 * igual, pero la bandeja puede no haberse enterado de una venta. Para eso el
 * servidor revisa al cerrar y contesta 409 `HAY_VENTAS_SIN_COBRO` con cuántas
 * son, por cuánto y si quien cierra puede cerrar igual (un administrador). Lo
 * que dice `message` ya viene listo para la cajera.
 */
export const HAY_VENTAS_SIN_COBRO = 'HAY_VENTAS_SIN_COBRO'

export interface CierreConVentasSinCobro {
  /** Lo que dice el servidor: cuántas, por cuánto y que hay que cobrarlas o anularlas. */
  mensaje: string
  cantidad: number
  pendiente: number
  /** Solo un administrador: puede repetir el cierre con `cerrarConVentasSinCobro`. */
  puedeCerrarIgual: boolean
}

/**
 * Si el error del cierre es el freno de las ventas sin cobro, sus datos; si es
 * cualquier otro, null (y la pantalla lo muestra como siempre).
 */
export function ventasSinCobroAlCerrar(e: unknown): CierreConVentasSinCobro | null {
  const { status, codigo } = detalleDelError(e)
  if (status !== 409 || codigo !== HAY_VENTAS_SIN_COBRO) return null
  const cuerpo = (e as { cuerpo?: Record<string, unknown> | null }).cuerpo ?? {}
  const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return {
    mensaje: e instanceof Error ? e.message : '',
    cantidad: numero(cuerpo.cantidad),
    pendiente: numero(cuerpo.pendiente),
    // Solo un sí explícito: si no viene, no se ofrece cerrar igual.
    puedeCerrarIgual: cuerpo.puedeCerrarIgual === true,
  }
}

/** El botón del administrador: "Cerrar igual (quedan 2 ventas sin cobro por $6.290)". */
export function textoDeCerrarIgual({ cantidad, pendiente }: Pick<CierreConVentasSinCobro, 'cantidad' | 'pendiente'>): string {
  const cuantas = cantidad === 1 ? 'queda 1 venta' : `quedan ${cantidad} ventas`
  return `Cerrar igual (${cuantas} sin cobro por ${clp(pendiente)})`
}

/**
 * Lo que hace cada pantalla de cierre con un error al cerrar: si es el freno
 * de las ventas sin cobro, lo anota (para el botón del administrador) y pone
 * al día la bandeja, que no se había enterado: así el aviso de siempre las
 * muestra. Cualquier otro error borra lo anotado. El mensaje lo muestra la
 * pantalla donde muestra los demás errores del cierre.
 */
export function alFrenarElServidor(e: unknown, anotar: (sinCobro: CierreConVentasSinCobro | null) => void): void {
  const sinCobro = ventasSinCobroAlCerrar(e)
  anotar(sinCobro)
  if (sinCobro !== null) avisarQueCambioLaBandeja()
}
