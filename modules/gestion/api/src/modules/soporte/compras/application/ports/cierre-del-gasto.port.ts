/**
 * Lo que compras le pregunta a tesorería antes de anular un gasto de hoy:
 * ¿la plata de este gasto ya se contó en un cierre de caja? Si se contó, ese
 * turno ya cuadró con el gasto adentro y anularlo cambia un cierre hecho: lo
 * autoriza un administrador con su clave.
 */
export abstract class CierreDelGastoPort {
  abstract yaSeContoEnUnCierre(gastoId: string): Promise<boolean>;
}
