/**
 * LAS LECCIONES DE "APRENDE A USARLO" QUE CADA PERSONA YA VIO (19-10-2026).
 *
 * Se guardaban solo en el navegador: en el celular, o en otro computador del
 * local, la persona volvía a ver todas como nuevas. Ahora quedan en el
 * servidor, por persona. Solo el nombre de la parte; nada más.
 */
export abstract class LeccionesVistasPort {
  abstract deLaPersona(usuarioId: string): Promise<string[]>;
  /** Anota una como vista (idempotente) y devuelve todas las que lleva. */
  abstract anotar(usuarioId: string, parte: string): Promise<string[]>;
}
