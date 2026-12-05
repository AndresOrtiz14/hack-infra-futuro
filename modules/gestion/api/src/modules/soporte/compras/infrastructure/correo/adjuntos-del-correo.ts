import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { simpleParser } from 'mailparser';
import { textoDeLosBytes } from '../http/xml-del-archivo';

/**
 * Un correo de proveedor trae el texto, el XML y el PDF. Uno con cientos de
 * partes es armado: el lector de correos, pasadas unas mil, se queda pegado
 * para siempre sin dar error, y la petición no termina nunca.
 */
const PARTES_MAXIMAS = 200;
/** Si el lector tarda más que esto, se corta: el Worker guarda la copia. */
const ESPERA_MAXIMA_MS = 15_000;

export interface CorreoLeido {
  remitente: string;
  adjuntos: Array<{ nombre: string; xml: string }>;
}

/**
 * LOS XML QUE TRAE UN CORREO.
 *
 * El correo llega crudo, como lo entrega el servidor de correo. Se queda con
 * los adjuntos que son XML (por el nombre o por el tipo, porque cada sistema de
 * facturación los manda distinto) y los pasa a texto con la codificación que
 * cada uno declara: los DTE vienen en ISO-8859-1, y leerlos como UTF-8 rompe
 * las eñes de las razones sociales y de los productos.
 *
 * El PDF de la factura y las imágenes se ignoran: el documento es el XML.
 */
export async function adjuntosDelCorreo(crudo: Buffer): Promise<CorreoLeido> {
  const partes = crudo.toString('latin1').match(/\r?\ncontent-type:/gi)?.length ?? 0;
  if (partes > PARTES_MAXIMAS) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'CORREO_CON_DEMASIADAS_PARTES',
      message: `El correo trae ${partes} partes; una factura trae unas pocas.`,
    });
  }
  const correo = await conEspera(simpleParser(crudo));
  const remitente = correo.from?.value?.[0]?.address ?? correo.from?.text ?? '';
  const adjuntos = (correo.attachments ?? [])
    .filter((a) => /\.xml$/i.test(a.filename ?? '') || /xml/i.test(a.contentType ?? ''))
    .map((a) => ({ nombre: a.filename ?? 'documento.xml', xml: textoDeLosBytes(a.content) }));
  return { remitente, adjuntos };
}

function conEspera<T>(trabajo: Promise<T>): Promise<T> {
  let reloj: NodeJS.Timeout | undefined;
  const espera = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(
      () =>
        rechazar(
          new ServiceUnavailableException({
            statusCode: 503,
            code: 'CORREO_ILEGIBLE_A_TIEMPO',
            message: 'El correo no se pudo leer a tiempo.',
          }),
        ),
      ESPERA_MAXIMA_MS,
    );
  });
  return Promise.race([trabajo, espera]).finally(() => clearTimeout(reloj));
}
