/** Lo que nos sirve saber de un negocio que se acaba de registrar. */
export interface NegocioNuevo {
  nombre: string;
  subdominio: string;
  rubro: string;
  /** El plan con el que empieza la prueba. */
  plan: string;
  /** `null` si no dejó correo (las altas que hacemos a mano por la API). */
  correoDelDueno: string | null;
  /** Si se registró con su cuenta de Google. */
  conGoogle: boolean;
}

/**
 * AVISARNOS QUE SE REGISTRÓ UN NEGOCIO.
 *
 * Un negocio se registra solo, un domingo en la noche, y hasta ahora nos
 * enterábamos mirando la base. Con esto nos llega un aviso con lo necesario
 * para escribirle.
 *
 * NUNCA LANZA. El negocio ya está creado cuando se avisa: que el aviso no salga
 * es un problema nuestro, y no puede verse como un alta fallida del lado del
 * comerciante. Quien lo implementa deja el fallo en el log, con el negocio.
 */
export abstract class AvisoDeNegocioNuevoPort {
  abstract avisar(negocio: NegocioNuevo): Promise<void>;
}
