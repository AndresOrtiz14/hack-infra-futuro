/**
 * AL ANULAR UNA COMPRA, SU APORTE AL COSTO SE DESHACE CUANDO SE PUEDE SABER CON
 * CERTEZA CUÁL ERA.
 *
 * La factura cargada con $50.000 en vez de $5.000 dejaba el costo inflado aunque
 * se anulara: el margen de los reportes quedaba mintiendo hasta que alguien lo
 * corrigiera a mano, y nadie sabía que había que hacerlo.
 *
 * Volver al costo de antes es exacto SOLO si esa compra fue el último cambio
 * del costo: el número de ahora es justo el que dejó ella, y el de antes está
 * anotado en el historial. Si después entró otra compra (o alguien lo cambió a
 * mano), el promedio ya mezcló las dos y no se puede desarmar sin inventar: ahí
 * no se toca y se avisa, que es mejor que un costo adivinado.
 */

/** Lo que el historial anotó cuando la compra movió el costo. */
export interface AporteDeLaCompra {
  costoAnterior: number | null;
  costoNuevo: number;
  /** La compra no cambió el costo (mismo precio): no hay nada que deshacer. */
  sinCambio: boolean;
}

export type DecisionDeLaReversion =
  | { revertir: true; costo: number }
  | { revertir: false; motivo: 'no-cambio-el-costo' | 'cambio-despues' | 'era-el-primer-costo' };

export function decidirReversionDelCosto(entrada: {
  costoActual: number | null;
  aporte: AporteDeLaCompra;
  /** Hubo otro cambio de costo DESPUÉS de esta compra (otra compra o a mano). */
  huboCambiosDespues: boolean;
}): DecisionDeLaReversion {
  const { costoActual, aporte, huboCambiosDespues } = entrada;
  if (aporte.sinCambio) return { revertir: false, motivo: 'no-cambio-el-costo' };
  if (huboCambiosDespues || costoActual !== aporte.costoNuevo) {
    return { revertir: false, motivo: 'cambio-despues' };
  }
  // La primera compra fijó el costo: antes no había. Dejarlo sin costo sería
  // peor (el margen desaparece de los reportes); se avisa para que lo corrija.
  if (aporte.costoAnterior === null) return { revertir: false, motivo: 'era-el-primer-costo' };
  return { revertir: true, costo: aporte.costoAnterior };
}
