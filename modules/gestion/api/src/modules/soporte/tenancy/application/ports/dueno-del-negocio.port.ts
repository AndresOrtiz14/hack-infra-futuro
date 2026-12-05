/**
 * QUIÉN ES EL DUEÑO DEL NEGOCIO (19-10-2026). El correo del negocio es con el
 * que se recupera la cuenta del dueño: si lo cambia otro administrador, se
 * queda con el negocio. Tenancy no gobierna a las personas: lo cumple un
 * adapter que lee identidad.
 */
export abstract class DuenoDelNegocioPort {
  /**
   * `true` si esta persona es el dueño, o si el negocio no tiene dueño marcado
   * (los de antes cuyo dueño no se pudo saber): ahí sigue como siempre.
   */
  abstract puedeTocarLoDelDueno(usuarioId: string): Promise<boolean>;
}
