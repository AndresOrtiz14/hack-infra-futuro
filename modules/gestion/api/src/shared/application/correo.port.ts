/**
 * MANDAR UN CORREO.
 *
 * Hasta hoy el sistema no mandaba ninguno, y eso dejaba dos agujeros que se
 * notaban: el dueño que perdía su contraseña quedaba encerrado afuera hasta que
 * alguien de soporte se la reiniciara a mano, y el correo que dejaba al
 * registrarse no lo comprobaba nadie, así que un dígito mal tipeado se
 * descubría justo el día que hacía falta.
 *
 * El puerto está en `shared` a propósito: mandar correo no es de identidad ni
 * de tenancy, lo van a necesitar los avisos de vencimiento del certificado, el
 * fin de la prueba y lo que venga. Quién lo manda de verdad (Resend, un SMTP
 * propio, o nadie en la demo local) se decide afuera.
 */
export interface CorreoASalir {
  /** A quién. Uno solo: no mandamos correos a listas desde acá. */
  para: string;
  asunto: string;
  /**
   * El cuerpo en HTML. Va con su versión en texto porque hay clientes de correo
   * que no muestran HTML, y porque un correo sin texto plano puntúa peor en los
   * filtros de spam. Un correo de recuperación que cae en spam no existe.
   */
  html: string;
  texto: string;
  /**
   * Archivos que van con el correo. Lo usa la factura que se le manda al
   * cliente: el XML del documento y su PDF. Ausente es lo normal.
   */
  adjuntos?: AdjuntoDeCorreo[];
  /**
   * A dónde contesta el que aprieta "Responder", cuando no es la casilla de
   * ayuda de HiGestio. Ausente es la de siempre.
   */
  responderA?: string;
}

export interface AdjuntoDeCorreo {
  nombre: string;
  contenido: Buffer;
  /** 'application/xml', 'application/pdf'. */
  tipo: string;
}

export abstract class CorreoPort {
  /**
   * Manda el correo. Lanza si no se pudo.
   *
   * QUIEN LLAME DECIDE SI ESO ES GRAVE. Al registrarse, que falle el correo de
   * bienvenida no puede tumbar el alta: el negocio ya está creado y la persona
   * está esperando entrar. En cambio, al pedir recuperar la contraseña, que
   * falle el envío sí hay que decirlo, porque si no la persona se queda mirando
   * una bandeja vacía sin saber que no va a llegar nada.
   */
  abstract enviar(correo: CorreoASalir): Promise<void>;

  /**
   * ¿ESTA INSTALACIÓN MANDA CORREOS DE VERDAD?
   *
   * `false` cuando el correo solo se escribe en la consola del servidor, que es
   * lo que pasa en local y en cualquier instalación sin servicio configurado.
   * Lo pregunta el login para no ofrecer "olvidé mi contraseña" ni prometer un
   * correo de confirmación que nunca va a llegar: es peor quedarse esperando
   * una bandeja vacía que ver una puerta menos.
   */
  abstract estaConfigurado(): boolean;
}
