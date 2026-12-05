/**
 * Cómo está un local visto desde identidad, para decidir si se le puede
 * asignar a una persona.
 *
 * - `abierto`: existe, es de este negocio y opera.
 * - `cerrado`: existe y es de este negocio, pero ya no opera.
 * - `no-existe`: no está, o es de OTRO negocio. Las dos cosas se responden
 *   igual a propósito: decir "ese local existe pero no es tuyo" sería contarle
 *   a un negocio qué ids tienen los locales de otro.
 */
export type EstadoDelLocal = 'abierto' | 'cerrado' | 'no-existe';

/**
 * Los locales del negocio, vistos desde identidad.
 *
 * Es un puerto y no una llamada a tenancy por la razón de siempre: identidad
 * referencia el local de una persona, pero no lo gobierna. Abrir, cerrar y
 * corregir locales es de tenancy; identidad solo pregunta lo que necesita para
 * no dejar a alguien atado a un local donde no puede trabajar.
 */
export abstract class LocalesDelNegocioPort {
  /** En qué estado está ese local, en el negocio de la sesión. */
  abstract estado(sucursalId: string): Promise<EstadoDelLocal>;
  /** Cuántos locales abiertos tiene el negocio de la sesión. */
  abstract cuantosAbiertos(): Promise<number>;
}
