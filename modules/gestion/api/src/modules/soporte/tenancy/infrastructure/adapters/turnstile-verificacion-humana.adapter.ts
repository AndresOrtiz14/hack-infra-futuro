import { Logger } from '@nestjs/common';
import { VerificacionHumanaPort } from '../../application/ports/verificacion-humana.port';

/** Donde Cloudflare comprueba la respuesta de la casilla. */
export const SITEVERIFY_DE_TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cuánto se le espera, como mucho: el alta no puede quedarse girando por esto. */
export const ESPERA_MAXIMA_DE_TURNSTILE_MS = 5_000;

/**
 * Cumple `VerificacionHumanaPort` con Cloudflare Turnstile.
 *
 * Se habla con su API por HTTP, sin paquete de npm: es un POST con tres
 * campos. La clave secreta no se registra en ningún log.
 *
 * Sin clave secreta (`TURNSTILE_SECRET_KEY` vacía o ausente) queda apagado:
 * `estaActiva()` es `false` y el alta no pide nada.
 */
export class TurnstileVerificacionHumanaAdapter extends VerificacionHumanaPort {
  private readonly logger = new Logger(TurnstileVerificacionHumanaAdapter.name);

  constructor(
    private readonly claveSecreta: string,
    private readonly esperaMaximaMs: number = ESPERA_MAXIMA_DE_TURNSTILE_MS,
  ) {
    super();
  }

  estaActiva(): boolean {
    return this.claveSecreta.trim() !== '';
  }

  async esUnaPersona(respuesta: string, ip: string | null): Promise<boolean> {
    if (!this.estaActiva() || respuesta.trim() === '') return false;
    const cuerpo = new URLSearchParams({ secret: this.claveSecreta.trim(), response: respuesta });
    if (ip) cuerpo.set('remoteip', ip);
    try {
      const contestacion = await fetch(SITEVERIFY_DE_TURNSTILE, {
        method: 'POST',
        body: cuerpo,
        signal: AbortSignal.timeout(this.esperaMaximaMs),
      });
      if (!contestacion.ok) {
        this.logger.error(`Turnstile respondió ${contestacion.status}.`);
        return false;
      }
      const datos = (await contestacion.json()) as { success?: unknown };
      return datos.success === true;
    } catch {
      this.logger.error('No se pudo comprobar el captcha con Turnstile (sin conexión o sin respuesta a tiempo).');
      return false;
    }
  }
}
