import type { LocalActivo } from '../api/sucursales'

/**
 * EL LIBRO DE VENTAS DICE DE QUÉ LOCAL ES (revisión del 28-11-2026, #62).
 *
 * Parado en un local, el libro de ventas trae solo las ventas de ese local
 * (el servidor filtra por el local activo), mientras el de compras trae el
 * negocio entero, porque una factura de compra es del RUT. No lo decía en
 * ninguna parte: el contador recibía las ventas de un local como si fueran las
 * del negocio y declaraba de menos.
 *
 * Se eligió decirlo y no cambiar lo que trae: que traiga el negocio entero le
 * mostraría las ventas de los otros locales a quien está atado a uno.
 */
export function avisoDelLibroDelLocal(local: LocalActivo | null, nombre: string): string | null {
  if (local === null || local.alcance !== 'una' || local.disponibles.length < 2) return null
  const paraTodo =
    local.puedeVerTodos === false || !local.puedeElegir
      ? ''
      : ' Para el de todo el negocio, elige "Todos los locales" arriba.'
  return `El libro de ventas trae solo lo vendido en ${nombre}. El de compras trae el negocio entero.${paraTodo}`
}

/** El nombre del archivo, con el local cuando es de uno solo: así no se confunde con el del negocio. */
export function archivoDelLibroDeVentas(base: string, local: LocalActivo | null, nombre: string): string {
  if (avisoDelLibroDelLocal(local, nombre) === null) return base
  const sinTildes = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return sinTildes === '' ? base : `${base}-${sinTildes}`
}
