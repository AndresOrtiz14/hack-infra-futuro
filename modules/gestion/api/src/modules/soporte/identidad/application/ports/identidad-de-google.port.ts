/** Lo que Google afirma de quien está entrando, ya verificado. */
export interface IdentidadDeGoogle {
  email: string;
  /**
   * Si Google confirmó que esa casilla es de esta persona.
   *
   * NO es un detalle: cualquiera puede crear una cuenta de Google declarando un
   * correo ajeno, y hasta que Google no lo confirma ese dato no prueba nada. Es
   * la diferencia entre "dice llamarse así" y "es".
   */
  emailVerificado: boolean;
}

/**
 * Comprueba el token que Google le entrega al navegador.
 *
 * Es un puerto y no la librería directa porque la verificación es lo único
 * delicado de todo el flujo: hay que validar la firma contra las claves
 * públicas de Google (que rotan), que el token sea PARA NOSOTROS (`aud`), que
 * lo haya emitido Google (`iss`) y que no esté vencido. Con el puerto, el caso
 * de uso se prueba sin red y la implementación queda encerrada en un solo
 * archivo, que es donde conviene mirar cuando algo de esto cambie.
 */
export abstract class IdentidadDeGooglePort {
  /** `null` si el token no es válido. No explica por qué: al borde no le sirve. */
  abstract verificar(idToken: string): Promise<IdentidadDeGoogle | null>;
  /** `false` cuando el negocio no configuró Google: el botón ni se ofrece. */
  abstract estaConfigurado(): boolean;
}
