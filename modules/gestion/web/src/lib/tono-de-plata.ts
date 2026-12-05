/**
 * EL COLOR DE UN MONTO QUE ENTRA O SALE DE LA CAJA.
 *
 * Verde lo que entró y rojo lo que salió, pero solo si hubo algo: un "$0" en
 * rojo recién abierta la caja se leía como un problema que no existía.
 */
export function tonoDeMovimiento(monto: number, sentido: 'entra' | 'sale'): string {
  if (monto <= 0) return ''
  return sentido === 'entra' ? 'text-ok' : 'text-error'
}
