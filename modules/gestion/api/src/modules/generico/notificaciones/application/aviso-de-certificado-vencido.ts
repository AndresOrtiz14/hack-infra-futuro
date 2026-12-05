import { CorreoASalir } from '@shared/application/correo.port';
import { DuenoDelNegocio } from './ports/dueno-del-negocio.port';

/** Lo que trae `certificado.vencido` (fiscal, `certificado-vencido.event.ts`). */
export interface DatosDeCertificadoVencido {
  /** El `notValidAfter`, en ISO. */
  venceEl: string;
  /** `false` el día que vence; `true` desde que venció. */
  yaVencio: boolean;
}

const ZONA = 'America/Santiago';

function diaEnChile(instante: Date): string {
  return instante.toLocaleDateString('es-CL', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' });
}

function horaEnChile(instante: Date): string {
  return instante.toLocaleTimeString('es-CL', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false });
}

/**
 * El título y el mensaje del aviso, iguales en la campana y en el correo.
 *
 * `ahora` es el momento de la revisión: decide si el día que vence es "hoy" o
 * "mañana" en el calendario de Chile, que es el del comerciante.
 */
export function textoDelAvisoDeCertificadoVencido(
  datos: DatosDeCertificadoVencido,
  ahora: Date,
): { titulo: string; mensaje: string } {
  const vence = new Date(datos.venceEl);
  if (datos.yaVencio) {
    return {
      titulo: 'Tu certificado digital venció',
      mensaje:
        `Venció el ${diaEnChile(vence)} y desde entonces el SII rechaza cada boleta y factura que emites. ` +
        'Renuévalo con tu empresa certificadora y súbelo en Configuración, pestaña SII.',
    };
  }
  const cuando = diaEnChile(vence) === diaEnChile(ahora) ? 'hoy' : 'mañana';
  return {
    titulo: `Tu certificado digital vence ${cuando}`,
    mensaje:
      `Vence ${cuando} a las ${horaEnChile(vence)}. Desde esa hora el SII rechaza cada boleta y factura. ` +
      'Renuévalo con tu empresa certificadora y súbelo en Configuración, pestaña SII.',
  };
}

/** El mismo aviso por correo, con el enlace a la pestaña donde se sube el certificado. */
export function correoDeCertificadoVencido(
  dueno: DuenoDelNegocio,
  datos: DatosDeCertificadoVencido,
  ahora: Date,
): CorreoASalir {
  const { titulo, mensaje } = textoDelAvisoDeCertificadoVencido(datos, ahora);
  const enlace = `https://${dueno.subdominio}.higestio.com/configuracion?pestana=sii`;
  return {
    para: dueno.correo,
    asunto: titulo,
    html:
      '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px">' +
      `<p><strong>${escapar(dueno.nombreNegocio)}</strong>: ${escapar(mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">Subir el certificado</a></p>` +
      `<p style="color:#6a7281;font-size:13px">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      '</div>',
    texto: [`${dueno.nombreNegocio}: ${mensaje}`, '', 'Súbelo acá:', enlace].join('\n'),
  };
}

/** El día de Chile de la revisión: con él, el aviso entra una vez por día y vuelve al siguiente. */
export function diaDeLaRevision(ahora: Date): string {
  return ahora.toLocaleDateString('en-CA', { timeZone: ZONA });
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
