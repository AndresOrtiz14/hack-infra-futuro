import { Injectable, Logger } from '@nestjs/common';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';

/**
 * El correo que NO se manda: se escribe en la consola del servidor.
 *
 * Es lo que corre en la demo local y en los tests, donde no hay servicio de
 * correo configurado. Escribe el enlace completo a propósito: sin esto, probar
 * la recuperación de contraseña en local obligaría a ir a buscarlo a la base.
 *
 * En PRODUCCIÓN esto sería un desastre silencioso: la persona pide recuperar su
 * clave, el sistema dice que le llegó un correo, y el enlace quedó escrito en
 * un log que ella no puede leer. Por eso el módulo elige adapter según haya o
 * no clave de Resend, y avisa fuerte cuando en producción no la hay.
 *
 * Y si aun así corre en producción, NO ESCRIBE EL CONTENIDO: los correos de
 * recuperación y de confirmación llevan un token que abre la cuenta, y los
 * logs de Railway los lee cualquiera con acceso al proyecto y se quedan
 * guardados. Queda a quién iba y el asunto, que alcanza para saber que no salió.
 */
@Injectable()
export class CorreoALaConsolaAdapter extends CorreoPort {
  private readonly logger = new Logger(CorreoALaConsolaAdapter.name);

  /** `entorno` es para los tests; en la app es el del proceso. */
  constructor(private readonly entorno: NodeJS.ProcessEnv = process.env) {
    super();
  }

  /** Nunca sale un correo de acá, y el login tiene que poder saberlo. */
  estaConfigurado(): boolean {
    return false;
  }

  async enviar(correo: CorreoASalir): Promise<void> {
    const contenido =
      this.entorno.NODE_ENV === 'production'
        ? '(contenido omitido en producción: puede llevar enlaces con token)'
        : correo.texto;
    this.logger.log(
      `[CORREO NO ENVIADO, no hay servicio configurado]\n  Para: ${correo.para}\n  Asunto: ${correo.asunto}\n  ${contenido}` +
        (correo.adjuntos && correo.adjuntos.length > 0
          ? `\n  Adjuntos: ${correo.adjuntos.map((a) => `${a.nombre} (${a.contenido.length} bytes)`).join(', ')}`
          : ''),
    );
  }
}
