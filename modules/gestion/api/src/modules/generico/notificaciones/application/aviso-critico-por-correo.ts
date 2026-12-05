import { CorreoASalir } from '@shared/application/correo.port';
import { DuenoDelNegocio } from './ports/dueno-del-negocio.port';

export interface AvisoCritico {
  titulo: string;
  mensaje: string;
  /** La pantalla donde se resuelve, desde la raíz del negocio (`/caja`, `/configuracion?pestana=sii`). */
  ruta: string;
  /** Lo que dice el botón: "Revisar la caja", "Cargar el certificado". */
  boton: string;
}

/**
 * LO CRÍTICO TAMBIÉN POR CORREO (19-10-2026): el certificado que vence y el
 * cobro con tarjeta sin venta no pueden quedarse solo en la campana del que
 * entra a la app. Va al correo del negocio, que es el del dueño.
 */
export function correoDeAvisoCritico(dueno: DuenoDelNegocio, aviso: AvisoCritico): CorreoASalir {
  const enlace = `https://${dueno.subdominio}.higestio.com${aviso.ruta}`;
  return {
    para: dueno.correo,
    asunto: aviso.titulo,
    html:
      '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px">' +
      `<p><strong>${escapar(dueno.nombreNegocio)}</strong>: ${escapar(aviso.titulo)}.</p>` +
      `<p>${escapar(aviso.mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">${escapar(aviso.boton)}</a></p>` +
      `<p style="color:#6a7281;font-size:13px">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      '</div>',
    texto: [`${dueno.nombreNegocio}: ${aviso.titulo}.`, aviso.mensaje, '', `${aviso.boton}:`, enlace].join('\n'),
  };
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
