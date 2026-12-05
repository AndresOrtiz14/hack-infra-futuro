import type { Cliente } from '../api/clientes'

type DatosDelReceptor = Pick<Cliente, 'rut' | 'razonSocial' | 'giro' | 'direccionFiscal' | 'comuna'>

const vacio = (v: string | null | undefined) => (v ?? '').trim() === ''

/**
 * Lo que le falta a un cliente para poder facturarle, con el nombre con que se
 * completa en su ficha. Vacío si está listo.
 *
 * Es lo mismo que exige el backend al emitir (RUT, razón social, giro,
 * dirección y comuna). Sin mirarlo antes, el mostrador ofrecía cualquier
 * cliente con RUT, el backend rechazaba la factura con "necesita un cliente con
 * RUT y razón social" a uno que sí los tenía, y cada intento dejaba un borrador.
 */
export function faltaParaFacturar(cliente: DatosDelReceptor): string[] {
  const faltan: string[] = []
  if (vacio(cliente.rut)) faltan.push('RUT')
  if (vacio(cliente.razonSocial)) faltan.push('razón social')
  if (vacio(cliente.giro)) faltan.push('giro')
  if (vacio(cliente.direccionFiscal)) faltan.push('dirección')
  if (vacio(cliente.comuna)) faltan.push('comuna')
  return faltan
}

/** "giro", "giro y comuna", "giro, dirección y comuna". */
function enLista(partes: string[]): string {
  if (partes.length <= 1) return partes.join('')
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
}

/**
 * El aviso para el mostrador, o `null` si al cliente no le falta nada.
 * `dondeSeCompleta` es cómo se llama la pantalla de clientes en este rubro.
 */
export function avisoDeDatosDeFactura(
  nombre: string,
  cliente: DatosDelReceptor,
  dondeSeCompleta: string,
): string | null {
  const faltan = faltaParaFacturar(cliente)
  if (faltan.length === 0) return null
  return `Para facturarle a ${nombre} falta ${enLista(faltan)}. Complétalo en ${dondeSeCompleta}.`
}
