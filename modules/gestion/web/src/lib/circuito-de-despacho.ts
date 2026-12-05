export type Circuito = 'al_entregar' | 'con_guia'

/**
 * EL REPARTO "CON GUÍA" QUEDA ESCONDIDO (revisión del 28-11-2026, #126).
 *
 * Con guía, el pedido queda "entregado" apenas sale el camión: desaparece de
 * la lista y, si el cliente no estaba, no se puede anular ni repartir otro
 * día. Hasta que quede entregado recién al rendir, no se ofrece.
 *
 * Al negocio que ya lo tiene elegido se le siguen mostrando las dos formas,
 * para que vea cómo trabaja y pueda pasarse a "al entregar"; a los demás no se
 * les muestra nada que elegir.
 */
export function circuitosQueSeOfrecen(actual: Circuito | null | undefined): Circuito[] {
  return actual === 'con_guia' ? ['al_entregar', 'con_guia'] : ['al_entregar']
}

/** Lo que se le dice al negocio que trabaja con guía, mientras esa forma está escondida. */
export const AVISO_DEL_CIRCUITO_CON_GUIA =
  'Esta forma se está arreglando: el pedido queda entregado apenas sale el camión, y si el cliente no estaba no se ' +
  'puede anular ni repartir otro día. Te recomendamos "Se factura al entregar".'
