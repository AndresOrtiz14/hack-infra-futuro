import { CorreoASalir } from '@shared/application/correo.port';
import { DuenoDelNegocio } from './ports/dueno-del-negocio.port';

/** Lo que trae `folios.por_acabarse` (fiscal, `folios-por-acabarse.event.ts`). */
export interface DatosDeFoliosPorAcabarse {
  tipoDte: number;
  /** 7: quedan para una semana o menos (o 50 folios). 2: para dos días o menos (o 10). */
  nivel: number;
  foliosDisponibles: number;
  consumoUltimos7Dias: number;
  diasRestantes: number | null;
}

/** Como lo nombra el comerciante, no como lo numera el SII. */
export const NOMBRE_DEL_DOCUMENTO: Record<number, string> = {
  33: 'factura electrónica',
  34: 'factura exenta',
  39: 'boleta electrónica',
  41: 'boleta exenta',
  52: 'guía de despacho',
  56: 'nota de débito',
  61: 'nota de crédito',
};

function paraCuanto(dias: number | null): string {
  if (dias === null) return '';
  if (dias < 1) return ' para menos de un día';
  return dias === 1 ? ' para 1 día' : ` para unos ${dias} días`;
}

/** El título y el mensaje del aviso, iguales en la campana y en el correo. */
export function textoDelAvisoDeFolios(datos: DatosDeFoliosPorAcabarse): { titulo: string; mensaje: string } {
  const documento = NOMBRE_DEL_DOCUMENTO[datos.tipoDte] ?? `documento tipo ${datos.tipoDte}`;
  let titulo = `Se te acaban los folios de ${documento}`;
  if (datos.nivel > 2) {
    titulo =
      datos.diasRestantes === null
        ? `Te quedan pocos folios de ${documento}`
        : `Te quedan folios de ${documento}${paraCuanto(datos.diasRestantes)}`;
  }
  const ritmo = datos.consumoUltimos7Dias > 0 ? ` y en los últimos 7 días usaste ${datos.consumoUltimos7Dias}` : '';
  const mensaje =
    `Quedan ${datos.foliosDisponibles} folios${paraCuanto(datos.diasRestantes)}${ritmo}. ` +
    'Carga folios nuevos en Configuración, pestaña SII: sin folios, la venta no puede emitir su documento.';
  return { titulo, mensaje };
}

/** El mismo aviso por correo, con el enlace a la pestaña donde se cargan los folios. */
export function correoDeFoliosPorAcabarse(dueno: DuenoDelNegocio, datos: DatosDeFoliosPorAcabarse): CorreoASalir {
  const { titulo, mensaje } = textoDelAvisoDeFolios(datos);
  const enlace = `https://${dueno.subdominio}.higestio.com/configuracion?pestana=sii`;
  return {
    para: dueno.correo,
    asunto: titulo,
    html:
      '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px">' +
      `<p><strong>${escapar(dueno.nombreNegocio)}</strong>: ${escapar(mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">Cargar folios</a></p>` +
      `<p style="color:#6a7281;font-size:13px">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      '</div>',
    texto: [`${dueno.nombreNegocio}: ${mensaje}`, '', 'Cárgalos acá:', enlace].join('\n'),
  };
}

function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
