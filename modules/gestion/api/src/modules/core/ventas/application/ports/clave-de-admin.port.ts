/**
 * ¿Esta clave es la de un administrador del negocio? Lo sabe identidad; ventas
 * manda la clave y recibe sí o no, nunca ve un hash.
 */
export abstract class ClaveDeAdminPort {
  abstract confirmar(clave: string): Promise<boolean>;

  /**
   * Como `confirmar`, pero dice de qué administrador es la clave (su id), o
   * `null` si no es de ninguno. Opcional: quien no lo tiene anota la sesión.
   */
  quienAutoriza?(clave: string): Promise<string | null>;

  /**
   * El nombre de ese administrador, para la bitácora: lo autorizado con su
   * clave dice quién la escribió. Opcional: sin esto, la bitácora no lo nombra.
   */
  nombreDe?(usuarioId: string): Promise<string | null>;
}
