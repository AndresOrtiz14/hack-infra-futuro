import { Injectable, Logger } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { AvisoDeNegocioNuevoPort, NegocioNuevo } from '@modules/tenancy/domain/ports/aviso-de-negocio-nuevo.port';
import { correoDeNegocioNuevo } from '../../application/correo/plantillas-de-correo';

/** A quién le avisamos si nadie dijo otra cosa: la casilla que ya leemos. */
export const CORREO_AVISOS_POR_DEFECTO = 'contacto@higestio.com';

/**
 * Cumple `AvisoDeNegocioNuevoPort` con un correo a la plataforma.
 *
 * Vive en identidad por lo mismo que `AdminInicialAdapter`: el que manda los
 * correos del alta es identidad, y así la bienvenida y este aviso salen por el
 * mismo camino y con las mismas plantillas.
 *
 * NO LANZA NUNCA: el negocio ya existe cuando se avisa. Si el correo no sale,
 * queda en el log con el negocio, que es lo que pide O1-RN1.
 */
@Injectable()
export class AvisoDeNegocioNuevoPorCorreoAdapter extends AvisoDeNegocioNuevoPort {
  private readonly logger = new Logger(AvisoDeNegocioNuevoPorCorreoAdapter.name);

  constructor(private readonly correo: CorreoPort) {
    super();
  }

  async avisar(negocio: NegocioNuevo): Promise<void> {
    const para = (process.env.PLATAFORMA_CORREO_AVISOS ?? '').trim() || CORREO_AVISOS_POR_DEFECTO;
    try {
      await this.correo.enviar(correoDeNegocioNuevo({ para, ...negocio }));
    } catch (error) {
      this.logger.error(
        `No se pudo avisar el negocio nuevo ${negocio.nombre} (${negocio.subdominio}): ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
