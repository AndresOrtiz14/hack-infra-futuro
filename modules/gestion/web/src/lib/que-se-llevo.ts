import type { LineaVentaResumen, Venta } from '../api/ventas'
import type { NotaCredito } from '../api/notas-credito'
import { nombreDelDocumento } from './estado-venta'
import { numeroParaMostrar } from './numero-de-documento'

/**
 * QUÉ SE LLEVÓ EL CLIENTE EN UNA VENTA AL FIADO, EN UNA LÍNEA.
 *
 * El fiado de un cliente decía "Se llevó mercadería · +$1.850" y nada más: el
 * vecino pregunta "¿y eso qué fue?" y el almacenero tenía que ir a buscar la
 * boleta a Mis ventas. Ahora cada renglón dice "2 Charlot Vainilla · 1 Guarana"
 * debajo, como se anotaba en el cuaderno.
 *
 * El movimiento del fiado trae el id del comprobante que lo cargó (el
 * servidor lo carga al emitirse la venta, con `referenciaId` = id de la venta),
 * así que el detalle se pide a la venta misma.
 */

/** Cuántas cosas se nombran antes de resumir el resto en "y N más". */
const NOMBRADOS = 4

/** "2", "0,5 kg", "1,25 lt": las unidades sueltas sin unidad, lo que se pesa con la suya. */
function cantidadDe(l: Pick<LineaVentaResumen, 'cantidad' | 'unidadMedida'>): string {
  const numero = l.cantidad.toLocaleString('es-CL', { maximumFractionDigits: 3 })
  const unidad = (l.unidadMedida ?? '').trim().toLowerCase()
  return unidad === '' || unidad === 'un' || unidad === 'unidad' ? numero : `${numero} ${unidad}`
}

/** "2 Charlot Vainilla · 1 Guarana", y si son muchas, "… y 3 más". */
export function queSeLlevo(lineas: readonly Pick<LineaVentaResumen, 'cantidad' | 'unidadMedida' | 'descripcion'>[]): string {
  const nombradas = lineas.slice(0, NOMBRADOS).map((l) => `${cantidadDe(l)} ${l.descripcion.trim()}`)
  const resto = lineas.length - nombradas.length
  return resto > 0 ? `${nombradas.join(' · ')} y ${resto} más` : nombradas.join(' · ')
}

/** "Boleta N° 816": el papel de esa venta, para buscarlo si hace falta. */
export function papelDeLaVenta(venta: Pick<Venta, 'tipoDocumento' | 'correlativo' | 'folio' | 'folioAsignado'>): string {
  const numero = numeroParaMostrar(venta)
  return numero === '' ? nombreDelDocumento(venta.tipoDocumento) : `${nombreDelDocumento(venta.tipoDocumento)} ${numero}`
}

/**
 * QUÉ SE DEVOLVIÓ, debajo de la "Devolución" del fiado.
 *
 * La devolución rebaja la deuda con una nota de crédito, y el renglón decía
 * "Devolución · −$1.200" sin decir de qué. El movimiento trae el id de la nota
 * (`referenciaId`), y la nota trae sus líneas. `null` si la nota no tiene
 * líneas: ahí no se inventa nada.
 */
export function queSeDevolvio(nota: Pick<NotaCredito, 'lineas'>): string | null {
  const lineas = nota.lineas ?? []
  return lineas.length === 0 ? null : queSeLlevo(lineas)
}

/** "Nota de crédito N° 12": el papel de esa devolución. */
export function papelDeLaNota(nota: Pick<NotaCredito, 'folio' | 'correlativo'>): string {
  if (nota.folio != null) return `Nota de crédito N° ${nota.folio}`
  return `Nota de crédito sin folio · ref. ${nota.correlativo}`
}
