/**
 * M0-RF5: en qué caja se cobra. Es la caja del turno abierto en el local de la
 * sesión (hay a lo más uno por local); `null` si el local no abrió caja.
 */
export abstract class CajaDelTurnoPort {
  abstract cajaAbierta(): Promise<string | null>;

  /**
   * ¿El turno que estaba abierto en esa caja en el instante `desde` sigue
   * abierto? Para saber si el cobro que la máquina aprobó tarde todavía cae en
   * el turno de su venta (#27 de la lista del 29-11).
   */
  abstract turnoSigueAbierto(cajaId: string, desde: Date): Promise<boolean>;
}
