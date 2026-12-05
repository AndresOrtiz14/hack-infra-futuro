/**
 * CORRER ALGO A NOMBRE DE UN NEGOCIO.
 *
 * El correo de la casilla no trae sesión: llega de afuera, y es la dirección la
 * que dice de qué negocio es. Una vez que se sabe, todo lo que se guarda tiene
 * que quedar a nombre de ese negocio y de ningún otro. La aplicación no conoce
 * cómo se abre ese ámbito; lo pide por este puerto.
 */
export abstract class EnElNegocioPort {
  abstract correr<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T>;
}
