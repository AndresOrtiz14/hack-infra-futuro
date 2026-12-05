import type { DteDeLaVenta } from '../api/dte'
import type { FormaDevolucion, ReceptorDeLaVenta } from '../api/ventas'
import { formatearRut, normalizarRut, rutValido } from './rut'

/**
 * LA BOLETA QUE EL SII NO ACEPTÓ: qué se le dice al comerciante y qué puede
 * hacer (punto 2, decisiones del 18-10).
 *
 * La venta ya ocurrió: se cobró y la mercadería salió. Lo que falló es el
 * documento, así que hay dos caminos: corregir los datos del cliente y volver
 * a mandarla (o mandarla igual, hasta dos veces), o anular la venta
 * devolviendo la plata. Todo lo que se puede decidir sin pantalla vive acá.
 */

/** Cuántas veces se puede mandar igual que antes (lo mismo que el servidor). */
export const MAXIMO_SIN_CAMBIOS = 2

interface VentaRechazada {
  tipoDocumento: string
  folioAsignado?: number | null
  motivoRechazoSii?: string | null
  reenviosSinCambios?: number
  medioPago?: string | null
  formaPago?: string
  receptor?: ReceptorDeLaVenta | null
}

function nombre(tipoDocumento: string): string {
  return tipoDocumento === 'factura' ? 'factura' : 'boleta'
}

/** "El SII no aceptó esta boleta (folio N° 4567): RUT del receptor inválido." */
export function queDijoElSii(venta: VentaRechazada): string {
  const folio = venta.folioAsignado ? ` (folio N° ${venta.folioAsignado})` : ''
  const motivo = (venta.motivoRechazoSii ?? '').trim().replace(/[.\s]+$/, '')
  return motivo
    ? `El SII no aceptó esta ${nombre(venta.tipoDocumento)}${folio}: ${motivo}.`
    : `El SII no aceptó esta ${nombre(venta.tipoDocumento)}${folio}, sin decir el motivo.`
}

/** Cuántas veces más se puede mandar sin cambios. */
export function quedanSinCambios(venta: VentaRechazada): number {
  return Math.max(0, MAXIMO_SIN_CAMBIOS - (venta.reenviosSinCambios ?? 0))
}

/** La advertencia antes de mandarla igual: gasta un folio y casi siempre vuelve igual. */
export function advertenciaSinCambios(venta: VentaRechazada): string {
  const quedan = quedanSinCambios(venta)
  const cuantas = quedan === 1 ? 'Te queda 1 vez' : `Te quedan ${quedan} veces`
  return (
    'Se manda igual que antes, con un folio nuevo. Si el SII la rechazó por los datos del cliente, ' +
    `la va a volver a rechazar: en ese caso corrígelos. ${cuantas} sin cambios.`
  )
}

/**
 * CÓMO SE DEVUELVE, propuesto por cómo se pagó. El fiado no se devuelve en
 * plata: se le baja la deuda (que es "saldo a favor" en el sistema). La
 * tarjeta vuelve a la tarjeta. Lo demás, en efectivo. Siempre se puede cambiar.
 */
export function devolucionSugerida(venta: VentaRechazada): FormaDevolucion {
  if (venta.medioPago === 'fiado' || (venta.formaPago === 'credito' && !venta.medioPago)) return 'a_favor'
  if (venta.medioPago === 'debito' || venta.medioPago === 'credito') return 'tarjeta'
  return 'efectivo'
}

export const FORMAS_DE_DEVOLUCION: ReadonlyArray<{ id: FormaDevolucion; nombre: string }> = [
  { id: 'efectivo', nombre: 'En efectivo, de la caja' },
  { id: 'tarjeta', nombre: 'A la tarjeta (anulando el cobro en la máquina)' },
  { id: 'a_favor', nombre: 'Saldo a favor del cliente, o se le baja lo que debe' },
]

/** Los datos del cliente como se escriben en el formulario. */
export interface ClienteCorregido {
  rut: string
  razonSocial: string
  giro: string
  direccion: string
  comuna: string
  ciudad: string
}

/** El formulario arranca con lo que la venta tenía; el consumidor final, vacío. */
export function clienteParaCorregir(receptor: ReceptorDeLaVenta | null | undefined): ClienteCorregido {
  const generico = !receptor || normalizarRut(receptor.rut) === '66666666-6'
  return {
    rut: generico ? '' : formatearRut(receptor.rut),
    razonSocial: receptor?.razonSocial ?? '',
    giro: receptor?.giro ?? '',
    direccion: receptor?.direccion ?? '',
    comuna: receptor?.comuna ?? '',
    ciudad: receptor?.ciudad ?? '',
  }
}

/**
 * QUÉ FALTA PARA MANDARLA, dicho para corregirlo. `null` si está listo. La
 * factura pide los cinco datos que el SII exige; la boleta, el RUT y el
 * nombre. El servidor revisa lo mismo: esto es para no hacer un viaje en vano.
 */
export function faltaParaMandar(tipoDocumento: string, cliente: ClienteCorregido): string | null {
  if (!cliente.rut.trim()) return 'Escribe el RUT del cliente.'
  if (!rutValido(cliente.rut)) return 'Revisa el RUT: el dígito verificador no calza.'
  if (!cliente.razonSocial.trim()) return 'Escribe el nombre o la razón social del cliente.'
  if (tipoDocumento === 'factura') {
    const falta = [
      !cliente.giro.trim() && 'el giro',
      !cliente.direccion.trim() && 'la dirección',
      !cliente.comuna.trim() && 'la comuna',
    ].filter(Boolean)
    if (falta.length > 0) return `Para una factura falta ${falta.join(', ')}.`
  }
  return null
}

/** Lo que viaja al servidor: RUT limpio y los vacíos como null. */
export function receptorParaMandar(cliente: ClienteCorregido): ReceptorDeLaVenta {
  const o = (v: string) => (v.trim() === '' ? null : v.trim())
  return {
    rut: normalizarRut(cliente.rut),
    razonSocial: o(cliente.razonSocial),
    giro: o(cliente.giro),
    direccion: o(cliente.direccion),
    comuna: o(cliente.comuna),
    ciudad: o(cliente.ciudad),
  }
}

/** "Listo: salió de nuevo con el folio 4590. El 4567 quedó anulado." */
export function avisoDelReenvio(r: { folioNuevo: number; folioAnulado: number }): string {
  return `Listo: salió de nuevo al SII con el folio ${r.folioNuevo}. El ${r.folioAnulado} quedó anulado.`
}

/**
 * DESPUÉS DE MANDARLA CON FOLIO NUEVO, el papel que se llevó el cliente tiene
 * el folio que quedó anulado: se ofrece imprimir el nuevo y se dice por qué.
 */
export function papelDespuesDelReenvio(tipo: 'boleta' | 'factura' | 'ticket' | string): string {
  const doc = tipo === 'factura' ? 'La factura' : 'La boleta'
  return `${doc} que se llevó el cliente tiene el folio anulado. Imprime la nueva y entrégasela si vuelve, o guárdala con la venta.`
}

/**
 * LA LÍNEA DEL DETALLE DE UNA VENTA QUE SE VOLVIÓ A MANDAR: "Enviada de nuevo
 * · folio 4590 · el 4567 quedó anulado". `null` si salió con su primer folio.
 */
export function lineaDelReenvio(dte: Pick<DteDeLaVenta, 'folio' | 'foliosAnulados'> | null): string | null {
  const anulados = dte?.foliosAnulados ?? []
  if (anulados.length === 0 || dte?.folio == null) return null
  const viejos =
    anulados.length === 1 ? `el ${anulados[0]} quedó anulado` : `los ${anulados.join(', ')} quedaron anulados`
  return `Enviada de nuevo · folio ${dte.folio} · ${viejos}`
}

/**
 * LO QUE PASÓ CON "VOLVER A ENVIAR TODAS", en palabras: cuántas salieron y,
 * de las que no, cuál y por qué ("N° 12: Ya se mandó dos veces sin cambios...").
 */
export function resultadoDeReenviarTodas(r: {
  reenviadas: number
  sinReenviar: Array<{ numero: number | null; motivo: string }>
}): { aviso: string; detalle: string[] } {
  const salieron = r.reenviadas === 1 ? 'Salió 1 de nuevo al SII' : `Salieron ${r.reenviadas} de nuevo al SII`
  const noSalieron = r.sinReenviar.length
  const aviso =
    noSalieron === 0
      ? `${salieron}.`
      : `${salieron}. ${noSalieron === 1 ? '1 no salió' : `${noSalieron} no salieron`}: mira por qué abajo.`
  const detalle = r.sinReenviar.map((s) => `${s.numero ? `N° ${s.numero}` : 'Sin número'}: ${s.motivo}`)
  return { aviso, detalle }
}
