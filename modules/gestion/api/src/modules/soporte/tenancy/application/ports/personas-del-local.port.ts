/**
 * QUIÉNES TRABAJAN EN UN LOCAL. Lo pregunta el cierre de un local: cerrarlo
 * con personas asignadas las deja atadas a un local donde no pueden vender ni
 * abrir caja.
 *
 * Es un puerto y no una llamada a identidad porque tenancy no gobierna a las
 * personas: lo cumple un adapter de infraestructura.
 */
export abstract class PersonasDelLocalPort {
  /** Los nombres de las personas ACTIVAS asignadas a ese local (vacío si no hay). */
  abstract asignadas(sucursalId: string): Promise<string[]>;
}
