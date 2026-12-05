import { desdeCuando } from './caja-simple'

/**
 * DESDE CUÁNDO ESTÁ ABIERTA LA CAJA, dicho en Vender como se dice en Caja.
 *
 * Vender decía "caja abierta desde las 04:38" sin el día: una caja que viene
 * de ayer se leía igual que una abierta esta mañana, y el cierre de la noche
 * terminaba mezclando dos días. Ahora va el día, y si ya pasó más de un turno,
 * el mismo aviso que da Caja.
 */
export function cajaEnVender(
  fechaIso: string | null,
  ahora: Date = new Date(),
): { texto: string; aviso: string | null } | null {
  if (!fechaIso) return null
  const desde = desdeCuando(fechaIso, ahora)
  return {
    texto: `caja abierta desde ${desde.texto}`,
    aviso: desde.seOlvidoDeCerrar
      ? `La caja está abierta desde ${desde.texto} y no se cerró ese día. Ciérrala contando la plata del cajón y vuelve a abrirla.`
      : null,
  }
}
