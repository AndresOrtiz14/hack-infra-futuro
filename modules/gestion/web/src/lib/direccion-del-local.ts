import type { Emisor } from '../api/emisor'
import type { Sucursal } from '../api/sucursales'

/**
 * LA DIRECCIÓN DEL LOCAL QUE VENDE EN EL PAPEL (24-10-2026).
 *
 * La boleta y la factura llevan la dirección y la comuna del local desde el
 * que se vende, no la de la casa matriz. Es la misma regla del servidor
 * (`Sucursal.direccionParaDocumentos`): solo si el local tiene las dos y no es
 * el local principal; si no, la del negocio, que es la declarada al SII.
 */
export function direccionParaDocumentos(
  local: Pick<Sucursal, 'direccion' | 'esCasaMatriz'> & { comuna?: string | null } | null | undefined,
): { direccion: string; comuna: string } | null {
  if (!local || local.esCasaMatriz) return null
  const direccion = (local.direccion ?? '').trim()
  const comuna = (local.comuna ?? '').trim()
  return direccion !== '' && comuna !== '' ? { direccion, comuna } : null
}

/** El emisor del papel con la dirección del local que vende, si la tiene. */
export function emisorDelLocal(emisor: Emisor | null, local: Sucursal | null | undefined): Emisor | null {
  if (emisor === null) return null
  const delLocal = direccionParaDocumentos(local)
  return delLocal === null ? emisor : { ...emisor, direccionOrigen: delLocal.direccion, comunaOrigen: delLocal.comuna }
}

/**
 * Los locales abiertos que todavía no tienen dirección y comuna: sus boletas
 * salen con la dirección del negocio. El local principal no cuenta.
 */
export function localesSinDireccion(locales: Sucursal[]): Sucursal[] {
  return locales.filter((l) => l.activa && !l.esCasaMatriz && direccionParaDocumentos(l) === null)
}

/**
 * El local cuyo nombre va en el papel: el de la venta si se sabe (una
 * reimpresión desde "Todos los locales"), si no el local donde está parada la
 * sesión. `null` si no se sabe ninguno: el papel va con la dirección del negocio.
 */
export function localParaElPapel(
  activo: { sucursalId: string | null; disponibles: Sucursal[] } | null,
  sucursalId?: string | null,
): Sucursal | null {
  if (activo === null) return null
  const id = sucursalId ?? activo.sucursalId
  return id === null ? null : (activo.disponibles.find((s) => s.id === id) ?? null)
}
