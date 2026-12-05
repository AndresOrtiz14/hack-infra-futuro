/**
 * ¿LO QUE CREA EL NEGOCIO ES UNA PERSONA? (29-11-2026, #141 de la lista).
 *
 * El alta es pública, y hasta acá solo la frenaban tres por minuto por IP:
 * alguien podía llenar la base de negocios inventados y mandar miles de
 * correos de bienvenida desde nuestra casilla. Con un captcha (hoy, Cloudflare
 * Turnstile) la pantalla de registro manda una respuesta que solo se consigue
 * marcando la casilla, y el alta la comprueba antes de crear nada.
 *
 * Es un puerto porque tenancy no sabe hablar con Cloudflare, y para que los
 * tests no salgan a la red.
 */
export abstract class VerificacionHumanaPort {
  /**
   * Si esta instalación pide el captcha. Sin la clave secreta configurada, no
   * se pide nada y el alta sigue como siempre.
   */
  abstract estaActiva(): boolean;

  /**
   * Si la respuesta de la casilla vale. NO LANZA: si el servicio no contesta
   * o contesta raro, es `false` (el alta se rechaza y la persona reintenta).
   */
  abstract esUnaPersona(respuesta: string, ip: string | null): Promise<boolean>;
}
