import type { FacturaRecibida } from '../api/facturas-recibidas'

/**
 * LAS FACTURAS QUE LLEGAN POR LA CASILLA DEL SII, DICHAS PARA EL DUEÑO (F5.6 del
 * ciclo fiscal, 03-12-2026).
 *
 * Antes se firmaba solo un "ACEPTADO" a toda factura que llegaba, sin que nadie
 * la mirara. Ahora el servidor solo acusa recibo y el administrador decide:
 * aceptarla o reclamarla con su motivo. Si no la reclama en ocho días, la ley
 * la da por aceptada.
 */

const NOMBRE_DEL_DTE: Record<number, string> = {
  33: 'Factura',
  34: 'Factura exenta',
  46: 'Factura de compra',
  52: 'Guía de despacho',
  56: 'Nota de débito',
  61: 'Nota de crédito',
}

/** "Factura N° 1234", "Nota de crédito N° 88". */
export function queDocumentoEs(f: Pick<FacturaRecibida, 'tipoDte' | 'folio'>): string {
  return `${NOMBRE_DEL_DTE[f.tipoDte] ?? 'Documento'} N° ${f.folio}`
}

/** El proveedor por su nombre, o por su RUT si el documento no lo trae. */
export function proveedorDeLaFactura(f: Pick<FacturaRecibida, 'razonSocialEmisor' | 'rutEmisor'>): string {
  const nombre = (f.razonSocialEmisor ?? '').trim()
  return nombre === '' ? f.rutEmisor : nombre
}

const DOS_DIAS_MS = 2 * 24 * 60 * 60 * 1000

/** ¿Faltan menos de dos días para que venza el plazo de reclamo? Ahí va en color de aviso. */
export function plazoPorVencer(plazoParaReclamar: string, ahora: Date = new Date()): boolean {
  return new Date(plazoParaReclamar).getTime() - ahora.getTime() < DOS_DIAS_MS
}

/** El motivo del reclamo, limpio, si sirve (3 a 200 letras); si no, null. */
export function motivoDelReclamo(texto: string): string | null {
  const motivo = texto.trim()
  return motivo.length >= 3 && motivo.length <= 200 ? motivo : null
}

/** Lo que ya se decidió, para la pestaña "Todas". `null` si sigue pendiente. */
export function loQueSeDecidio(
  f: Pick<FacturaRecibida, 'decision' | 'decididoEn' | 'motivo'>,
  fecha: (iso: string) => string,
): string | null {
  const cuando = f.decididoEn ? ` el ${fecha(f.decididoEn)}` : ''
  if (f.decision === 'aceptado') return `Aceptada${cuando}`
  if (f.decision === 'reclamado') return `Reclamada${cuando}${f.motivo ? `: ${f.motivo}` : ''}`
  if (f.decision === 'no_aplica') return 'Llegó con errores: no hay nada que decidir'
  return null
}

/** El texto de ayuda de la sección. */
export const AYUDA_FACTURAS_RECIBIDAS =
  'Si no la reclamas en 8 días, la factura se da por aceptada. El reclamo que vale ante el SII se hace también en su Registro de Compras y Ventas.'

/** Las que se ven: las que esperan una decisión, o todas. */
export function facturasALaVista<T extends Pick<FacturaRecibida, 'decision'>>(facturas: readonly T[], todas: boolean): T[] {
  return todas ? [...facturas] : facturas.filter((f) => f.decision === 'pendiente')
}

/** Cuántas esperan una decisión. */
export function contarPorDecidir(facturas: ReadonlyArray<Pick<FacturaRecibida, 'decision'>>): number {
  return facturas.filter((f) => f.decision === 'pendiente').length
}
