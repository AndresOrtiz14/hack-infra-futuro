import { Injectable, Logger } from '@nestjs/common';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { NoSePudoEnviarElCorreoException } from '@shared/shared.exceptions';

/** De dónde salen los correos. Tiene que ser un dominio verificado en Resend. */
export const REMITENTE_POR_DEFECTO = 'HiGestio <avisos@higestio.com>';

/**
 * A DÓNDE LLEGA LO QUE EL COMERCIANTE CONTESTA.
 *
 * El remitente es una casilla que nadie lee: sin esto, el que aprieta
 * "Responder" para preguntar algo le escribe al vacío. Esta sí la leemos
 * (Cloudflare la reenvía), y es la misma que la app ofrece como ayuda.
 */
export const RESPONDER_A_POR_DEFECTO = 'contacto@higestio.com';

/**
 * CUÁNTO SE ESPERA A RESEND, como mucho (29-11-2026, #149 de la lista).
 *
 * Sin tope, un Resend pegado dejaba esperando a quien mandaba el correo: el
 * registro se quedaba girando, y "olvidé mi clave" también. Diez segundos le
 * sobran a una llamada que normalmente tarda menos de uno.
 */
export const ESPERA_MAXIMA_DE_RESEND_MS = 10_000;

/** Una variable puesta pero vacía cuenta como ausente: `CORREO_REMITENTE=` no es un remitente. */
function valorOPorDefecto(valor: string | undefined, porDefecto: string): string {
  const limpio = (valor ?? '').trim();
  return limpio === '' ? porDefecto : limpio;
}

/**
 * EL CORREO DICE EN QUÉ IDIOMA ESTÁ.
 *
 * Las plantillas son pedazos de HTML sin documento alrededor, así que no
 * declaraban idioma y el cliente de correo tenía que adivinarlo por las
 * palabras. Gmail adivinó mal: ofreció traducir "del inglés" la bienvenida de un
 * negocio de prueba llamado higestioTESTING, escrita entera en español. Se
 * envuelve acá, a la salida, para que valga para todos los correos y los que
 * vengan.
 *
 * El idioma va dos veces a propósito: en `<html>`, que es donde corresponde, y
 * en un `<div>` adentro, porque Gmail se queda solo con lo que hay dentro del
 * `<body>` y bota el resto.
 */
export function comoDocumentoEnEspanol(html: string): string {
  // Si ya viene armado no se toca: dos <html> anidados los arregla cada
  // cliente de correo a su manera.
  if (/<html[\s>]/i.test(html)) {
    return html;
  }
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"></head><body><div lang="es">${html}</div></body></html>`;
}

/**
 * Manda los correos por Resend.
 *
 * Se habla con su API por HTTP y no con su paquete de npm: es una sola llamada
 * con un JSON, y una dependencia menos que mantener y auditar.
 *
 * LA CLAVE NO SE REGISTRA EN NINGÚN LADO. Ni en un log de error, ni en el
 * mensaje de la excepción: los logs de producción los lee más gente que la que
 * puede ver las variables del servidor.
 */
@Injectable()
export class ResendCorreoAdapter extends CorreoPort {
  private readonly logger = new Logger(ResendCorreoAdapter.name);

  constructor(
    private readonly apiKey: string,
    private readonly remitente: string = valorOPorDefecto(process.env.CORREO_REMITENTE, REMITENTE_POR_DEFECTO),
    private readonly responderA: string = valorOPorDefecto(process.env.CORREO_RESPONDER_A, RESPONDER_A_POR_DEFECTO),
    private readonly esperaMaximaMs: number = ESPERA_MAXIMA_DE_RESEND_MS,
  ) {
    super();
  }

  /**
   * Hay servicio de correo. Que exista este adapter ya significa que había
   * clave: el módulo no lo construye sin ella.
   */
  estaConfigurado(): boolean {
    return true;
  }

  async enviar(correo: CorreoASalir): Promise<void> {
    let respuesta: Response;
    const corte = AbortSignal.timeout(this.esperaMaximaMs);
    try {
      respuesta = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: corte,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.remitente,
          to: [correo.para],
          reply_to: correo.responderA ?? this.responderA,
          subject: correo.asunto,
          html: comoDocumentoEnEspanol(correo.html),
          text: correo.texto,
          // Resend recibe los archivos en base64, dentro del mismo JSON.
          ...(correo.adjuntos && correo.adjuntos.length > 0
            ? {
                attachments: correo.adjuntos.map((a) => ({
                  filename: a.nombre,
                  content: a.contenido.toString('base64'),
                  content_type: a.tipo,
                })),
              }
            : {}),
        }),
      });
    } catch {
      // Sin conexión con Resend, o no contestó a tiempo. El destinatario NO se
      // registra completo: un log con correos adentro es una lista de clientes
      // a la vista.
      if (corte.aborted) {
        this.logger.error(`Resend no contestó en ${this.esperaMaximaMs} ms.`);
        throw new NoSePudoEnviarElCorreoException('el servicio de correo no contestó a tiempo');
      }
      this.logger.error('No se pudo llegar a Resend.');
      throw new NoSePudoEnviarElCorreoException('no pudimos conectarnos con el servicio de correo');
    }

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      this.logger.error(`Resend respondió ${respuesta.status}: ${detalle.slice(0, 200)}`);
      throw new NoSePudoEnviarElCorreoException(`el servicio de correo respondió ${respuesta.status}`);
    }
  }
}
