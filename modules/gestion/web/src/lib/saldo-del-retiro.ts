/**
 * CUÁNTO SE COBRA AL ENTREGAR UN ENCARGO (revisión del 28-11-2026).
 *
 * La boleta del retiro pasa por las promociones, así que puede salir más
 * barata que el encargo. La pantalla decía "Cobrar $20.000" con el saldo de
 * lista, la caja esperaba los $17.000 de la boleta y el cliente pagaba de más.
 * Ahora se le pregunta al servidor, que arma la misma boleta sin guardarla.
 */

/** Lo que contesta `GET /encargos/:id/saldo-del-retiro`. */
export interface SaldoDelRetiro {
  /** Lo que sale la boleta, con la promo si hay. */
  total: number
  /** Lo que ya dejó. */
  abono: number
  /** Lo que se cobra ahora. */
  saldo: number
  /** Lo que el abono pasa de la boleta: se le devuelve. */
  sobrante: number
}

export interface CobroDelRetiro extends SaldoDelRetiro {
  /** La boleta no sale por lo que dice el encargo (una promo la bajó). */
  boletaDistinta: boolean
}

/**
 * Lo que se muestra y se cobra. Sin la respuesta del servidor (un servidor de
 * antes, o se cortó la señal), lo de lista, como siempre.
 */
export function cobroDelRetiro(
  encargo: { total: number; senia: number; saldo: number },
  delServidor: SaldoDelRetiro | null,
): CobroDelRetiro {
  if (delServidor === null) {
    return { total: encargo.total, abono: encargo.senia, saldo: encargo.saldo, sobrante: 0, boletaDistinta: false }
  }
  return { ...delServidor, boletaDistinta: delServidor.total !== encargo.total }
}
