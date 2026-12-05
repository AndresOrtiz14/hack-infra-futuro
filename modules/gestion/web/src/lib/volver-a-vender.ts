/**
 * "Abrir la caja" desde Vender lleva a Caja con esta marca, y al abrirla se
 * vuelve solo a Vender: el cajero fue a abrir la caja para vender, y en Caja no
 * hay botón para volver (en celular había que ir al menú).
 */
export const ABRIR_LA_CAJA_DESDE_VENDER = '/caja?volver=vender'

/**
 * A dónde ir después de abrir la caja, o `null` para quedarse en Caja. Si abrió
 * con otro monto que el contado, se queda: el aviso pide revisarlo antes de
 * vender, y mandarlo a Vender en el mismo momento lo contradice.
 */
export function destinoTrasAbrirLaCaja(search: string, abrioConLoContado = true): string | null {
  if (!abrioConLoContado) return null
  return new URLSearchParams(search).get('volver') === 'vender' ? '/pos' : null
}
