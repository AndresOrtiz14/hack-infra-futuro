/**
 * DESHACER EL "VACIAR" DE LA CUENTA EN VENDER.
 *
 * Antes "Vaciar" preguntaba "¿Seguro?" cada vez. A la décima cuenta del día la
 * pregunta se contesta sin leerla, así que no protegía al que se equivocaba, y
 * al que sí quería vaciar le costaba un toque más con la fila esperando. Ahora
 * vacía al tiro y deja un aviso "Cuenta vaciada · Deshacer" que devuelve la
 * cuenta tal cual: los mismos renglones (también el pesado en la balanza o el
 * que no tenía código), el cliente, el documento y el medio de pago.
 *
 * Lo que NO vuelve es la clave del intento de cobro. Vaciar la olvida (ver
 * `intentoTrasCambiarLaCuenta`) y deshacer no la trae de vuelta: esa clave pudo
 * viajar ya en un cobro, y reusarla podría devolver una venta vieja en vez de
 * cobrar la de ahora. El cobro siguiente arma una clave nueva, como cualquier
 * cuenta recién armada.
 */

/** Lo que tenía la cuenta justo antes de vaciarla. */
export interface CuentaVaciada<R, D extends string = string, M extends string = string> {
  /** Cuál vaciado es: un aviso viejo no puede devolver una cuenta que no es la suya. */
  vez: number
  renglones: R[]
  clienteId: string
  tipoDoc: D
  /** Si el comprobante interno se eligió a mano (el documento no vuelve solo al de siempre). */
  internoAMano: boolean
  medioPago: M
  paga: string
}

/** Por qué no se pudo deshacer, en palabras del mostrador. */
export type NoSePudoDeshacer = 'ya-no' | 'cuenta-armada' | 'cobrando'

export type ResultadoDeshacer<R, D extends string, M extends string> =
  | { ok: true; cuenta: CuentaVaciada<R, D, M> }
  | { ok: false; motivo: NoSePudoDeshacer }

/**
 * ¿SE PUEDE DEVOLVER ESTA CUENTA?
 *
 * - Solo la del último vaciado, y una sola vez: el aviso del vaciado anterior
 *   (o el doble toque en Deshacer) no devuelve nada.
 * - No si ya se empezó otra cuenta: pisarla borraría lo que el cajero acaba de
 *   pasar por el lector, que es justo el error que esto viene a evitar.
 * - No con un cobro en curso.
 */
export function deshacerVaciado<R, D extends string, M extends string>(
  guardada: CuentaVaciada<R, D, M> | null,
  vez: number,
  ahora: { renglones: number; cobrando: boolean },
): ResultadoDeshacer<R, D, M> {
  if (guardada === null || guardada.vez !== vez) return { ok: false, motivo: 'ya-no' }
  if (ahora.cobrando) return { ok: false, motivo: 'cobrando' }
  if (ahora.renglones > 0) return { ok: false, motivo: 'cuenta-armada' }
  return { ok: true, cuenta: guardada }
}

/** Lo que se le dice al cajero cuando Deshacer no pudo. */
export function avisoDeNoSePudo(motivo: NoSePudoDeshacer): string {
  switch (motivo) {
    case 'cuenta-armada':
      return 'Ya empezaste otra cuenta: la vaciada no se puede devolver encima'
    case 'cobrando':
      return 'Espera a que termine el cobro'
    case 'ya-no':
      return 'Esa cuenta ya no se puede devolver'
  }
}

/** El texto del aviso que ofrece deshacer. */
export const AVISO_CUENTA_VACIADA = 'Cuenta vaciada'
