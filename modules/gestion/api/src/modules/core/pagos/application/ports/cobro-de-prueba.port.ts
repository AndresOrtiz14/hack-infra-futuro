/** Cómo quedó el cobro de prueba apenas se mandó. */
export interface CobroDePruebaMandado {
  intentoId: string;
  /** El estado del intento recién mandado ('en_terminal', 'rechazado', ...). */
  estado: string;
  /** Por qué no llegó a la máquina, ya en palabras. */
  motivo: string | null;
}

/**
 * EL COBRO DE PRUEBA DE TUU (M2-RF6): TUU no tiene cómo confirmar una máquina
 * sin mandarle un cobro, así que la prueba es un cobro de monto mínimo que el
 * dueño rechaza en la máquina. Se sigue igual que cualquier cobro, por su
 * `intentoId`.
 *
 * Es un puerto para que la prueba no dependa de cómo se crea un intento por
 * dentro: eso es del circuito del cobro.
 */
export abstract class CobroDePruebaPort {
  /** `sucursalId`: el local de la máquina, que es donde queda anotado el intento. */
  abstract mandar(params: { terminalId: string; montoPesos: number; sucursalId: string }): Promise<CobroDePruebaMandado>;
}
