import { Injectable, Logger } from '@nestjs/common';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import * as nodemailer from 'nodemailer';
import {
  CasillaDeIntercambioPort,
  CorreoConDocumentos,
  RespuestaPorCorreo,
} from '../../domain/ports/casilla-de-intercambio.port';

/**
 * LA CASILLA DE INTERCAMBIO, POR CORREO DE VERDAD.
 *
 * Lee por IMAP los correos sin leer, se queda con los adjuntos que son envíos
 * de DTE, y contesta por SMTP. No hay API acá: el intercambio entre
 * contribuyentes en Chile es correo electrónico, y así lo define el SII.
 *
 * LOS DTE VIAJAN EN ISO-8859-1, no en UTF-8. Leerlos como UTF-8 rompe las eñes
 * y los acentos de las razones sociales, y un solo carácter distinto invalida
 * la firma del emisor. Por eso se decodifican en latin1 al leer y se vuelven a
 * codificar en latin1 al responder.
 *
 * SE PROCESAN LOS NO LEÍDOS, y se marcan leídos DESPUÉS de contestar. Si el
 * proceso muere en el medio, el correo se vuelve a procesar: contestar dos
 * veces es ruido, no contestar es incumplir un plazo legal.
 *
 * LO QUE NO SABE HACER TODAVÍA: adjuntos comprimidos. Hay proveedores que
 * mandan el XML dentro de un .zip; eso se ve como un correo sin documentos y
 * queda sin leer en vez de darse por atendido.
 */
@Injectable()
export class CasillaImapAdapter extends CasillaDeIntercambioPort {
  private readonly logger = new Logger(CasillaImapAdapter.name);

  private get config() {
    return {
      host: process.env.INTERCAMBIO_IMAP_HOST ?? '',
      puerto: Number(process.env.INTERCAMBIO_IMAP_PUERTO ?? '993'),
      usuario: process.env.INTERCAMBIO_USUARIO ?? '',
      clave: process.env.INTERCAMBIO_CLAVE ?? '',
      smtpHost: process.env.INTERCAMBIO_SMTP_HOST ?? '',
      smtpPuerto: Number(process.env.INTERCAMBIO_SMTP_PUERTO ?? '587'),
      correo: process.env.INTERCAMBIO_CORREO ?? '',
    };
  }

  async documentosSinLeer(): Promise<CorreoConDocumentos[]> {
    const correos: CorreoConDocumentos[] = [];

    await this.conLaCasilla(async (cliente) => {
      const sinLeer = await cliente.search({ seen: false });
      if (!sinLeer || sinLeer.length === 0) return;

      for (const uid of sinLeer) {
        const mensaje = await cliente.fetchOne(String(uid), { source: true }, { uid: true });
        if (!mensaje || !mensaje.source) continue;

        const correo = await simpleParser(mensaje.source);
        const adjuntos = (correo.attachments ?? [])
          .map((adjunto) => ({
            nombre: adjunto.filename ?? 'adjunto.xml',
            contenido: adjunto.content.toString('latin1'),
          }))
          .filter((adjunto) => pareceEnvioDeDte(adjunto.contenido));

        if (adjuntos.length === 0) continue;

        correos.push({
          id: String(uid),
          remitente: correo.from?.value?.[0]?.address ?? '',
          asunto: correo.subject ?? '',
          fecha: correo.date ?? new Date(),
          adjuntos,
        });
      }
    });

    return correos;
  }

  async responder(respuesta: RespuestaPorCorreo): Promise<void> {
    const config = this.config;
    const transporte = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPuerto,
      // 465 es TLS desde el saludo; 587 empieza en claro y sube con STARTTLS.
      secure: config.smtpPuerto === 465,
      auth: { user: config.usuario, pass: config.clave },
    });

    await transporte.sendMail({
      from: config.correo,
      to: respuesta.para,
      subject: respuesta.asunto,
      text: respuesta.cuerpo,
      attachments: respuesta.adjuntos.map((adjunto) => ({
        filename: adjunto.nombre,
        content: Buffer.from(adjunto.contenido, 'latin1'),
        contentType: 'application/xml',
      })),
    });

    this.logger.log(`Contestado a ${respuesta.para}: ${respuesta.adjuntos.length} archivos`);
  }

  async marcarAtendido(id: string): Promise<void> {
    await this.conLaCasilla(async (cliente) => {
      await cliente.messageFlagsAdd(id, ['\\Seen'], { uid: true });
    });
  }

  /**
   * Abre la casilla, hace lo suyo y la cierra, siempre. Una conexión IMAP viva
   * que nadie cierra deja al servidor con la casilla bloqueada, y la corrida
   * siguiente no puede entrar.
   */
  private async conLaCasilla(hacer: (cliente: ImapFlow) => Promise<void>): Promise<void> {
    const config = this.config;
    if (config.host === '' || config.usuario === '') {
      throw new Error(
        'La casilla de intercambio no está configurada: faltan INTERCAMBIO_IMAP_HOST e INTERCAMBIO_USUARIO.',
      );
    }

    const cliente = new ImapFlow({
      host: config.host,
      port: config.puerto,
      secure: config.puerto === 993,
      auth: { user: config.usuario, pass: config.clave },
      logger: false,
    });

    await cliente.connect();
    const cerrojo = await cliente.getMailboxLock('INBOX');
    try {
      await hacer(cliente);
    } finally {
      cerrojo.release();
      await cliente.logout();
    }
  }
}

/**
 * Si el adjunto es un envío de DTE. Se mira el CONTENIDO y no el nombre: hay
 * emisores que mandan el archivo como `documento.txt` o sin extensión, y hay
 * XML adjuntos que no tienen nada que ver.
 */
export function pareceEnvioDeDte(contenido: string): boolean {
  const principio = contenido.slice(0, 4000);
  return /<(EnvioDTE|EnvioBOLETA)[\s>]/.test(principio);
}
