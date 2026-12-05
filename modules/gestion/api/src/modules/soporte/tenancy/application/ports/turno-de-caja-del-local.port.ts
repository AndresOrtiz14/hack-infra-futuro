/**
 * SI EL LOCAL TIENE LA CAJA ABIERTA. Lo pregunta el cierre de un local: cerrar
 * uno con el turno abierto deja esa plata sin cerrar y al equipo vendiendo sin
 * que el dueño lo vea.
 *
 * Es un puerto y no una llamada a tesorería a secas porque tenancy no conoce a
 * tesorería: lo cumple un adapter de infraestructura.
 */
export abstract class TurnoDeCajaDelLocalPort {
  /** El nombre de la caja con turno abierto en ese local, o null si no hay. */
  abstract cajaConTurnoAbierto(sucursalId: string): Promise<string | null>;
}
