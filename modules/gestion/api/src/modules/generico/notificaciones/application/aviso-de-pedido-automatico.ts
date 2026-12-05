import { CorreoASalir } from '@shared/application/correo.port';
import { DuenoDelNegocio } from './ports/dueno-del-negocio.port';

/** Lo que trae `folios.pedidos_solos` (fiscal, `folios-pedidos-solos.event.ts`). */
export interface DatosDeFoliosPedidosSolos {
  tipoDte: number;
  cantidad: number;
  desde: number;
  hasta: number;
}

/** Lo que trae `folios.pedido_automatico_fallo` (fiscal, `pedido-automatico-de-folios-fallo.event.ts`). */
export interface DatosDelPedidoFallido {
  tipoDte: number;
  motivo: string;
  /** Con este fallo el sistema dejó de intentarlo solo. */
  detenido: boolean;
  /**
   * El SII ya asignó un rango que no quedó cargado. Opcionales porque los
   * primeros eventos no los traían.
   */
  rangoAsignado?: boolean;
  desde?: number | null;
  hasta?: number | null;
}

/**
 * Como dice el comerciante "folios de boleta": sin el "electrónica", que en
 * una frase sobre folios del SII sobra.
 */
const NOMBRE_CORTO: Record<number, string> = {
  33: 'factura',
  34: 'factura exenta',
  39: 'boleta',
  41: 'boleta exenta',
  52: 'guía de despacho',
  56: 'nota de débito',
  61: 'nota de crédito',
};

function documento(tipoDte: number): string {
  return NOMBRE_CORTO[tipoDte] ?? `documento tipo ${tipoDte}`;
}

function numero(valor: number): string {
  return valor.toLocaleString('es-CL');
}

/** El motivo va en medio de una frase: sin espacios ni punto al final, que pone la frase. */
function enLaFrase(motivo: string): string {
  return motivo.trim().replace(/[.\s]+$/, '') || 'el SII no dio ningún motivo';
}

export function textoDeFoliosPedidosSolos(datos: DatosDeFoliosPedidosSolos): { titulo: string; mensaje: string } {
  return {
    titulo: `Pedimos folios de ${documento(datos.tipoDte)} al SII`,
    mensaje:
      `Pedimos ${numero(datos.cantidad)} folios de ${documento(datos.tipoDte)} al SII: ` +
      `del ${numero(datos.desde)} al ${numero(datos.hasta)}.`,
  };
}

/**
 * El fallo dice qué contestó el SII y qué va a pasar. Al tercero seguido el
 * sistema deja de intentarlo solo, y el aviso dice cómo destrabarlo: sin eso
 * el dueño creería que los folios se siguen pidiendo.
 */
export function textoDelPedidoFallido(datos: DatosDelPedidoFallido): { titulo: string; mensaje: string } {
  const de = documento(datos.tipoDte);
  if (datos.rangoAsignado) {
    return textoDelRangoSinCargar(datos);
  }
  if (datos.detenido) {
    return {
      titulo: `Dejamos de pedir folios de ${de} solos`,
      mensaje:
        `Dejamos de pedir folios de ${de} solos después de 3 intentos fallidos: ${enLaFrase(datos.motivo)}. ` +
        'Revísalo y vuelve a guardar el pedido automático en Configuración, SII.',
    };
  }
  return {
    titulo: `No pudimos pedir folios de ${de} al SII`,
    mensaje: `No pudimos pedir folios de ${de} al SII: ${enLaFrase(datos.motivo)}. Lo volvemos a intentar mañana.`,
  };
}

/**
 * EL SII YA ASIGNÓ UN RANGO QUE NO QUEDÓ CARGADO. El aviso tiene que decir qué
 * hacer, porque nadie más lo va a hacer: el rango está en el sitio del SII y
 * pedir de nuevo quemaría otro. Por eso también dice que dejamos de pedir.
 */
function textoDelRangoSinCargar(datos: DatosDelPedidoFallido): { titulo: string; mensaje: string } {
  const de = documento(datos.tipoDte);
  const { desde, hasta } = datos;
  const queAsigno =
    typeof desde === 'number' && typeof hasta === 'number'
      ? `El SII ya asignó los folios de ${de} del ${numero(desde)} al ${numero(hasta)}`
      : `Puede que el SII ya haya asignado un rango de folios de ${de}`;
  return {
    titulo: `El SII asignó folios de ${de} que no quedaron cargados`,
    mensaje:
      `${queAsigno}, pero no quedaron cargados: ${enLaFrase(datos.motivo)}. Bájalos desde el sitio del SII, ` +
      'en Timbraje electrónico, reobteniendo el folio, y cárgalos en Configuración, SII. ' +
      `Dejamos de pedir folios de ${de} solos hasta que vuelvas a guardar el pedido automático.`,
  };
}

/**
 * El mismo aviso del fallo por correo, con el enlace a la pestaña del SII. Va
 * por correo porque un pedido que falla es un negocio que se puede quedar sin
 * folios, y el dueño que no entra a la app en toda la semana igual tiene que
 * enterarse. Mismo formato que el de folios por acabarse.
 */
export function correoDelPedidoFallido(dueno: DuenoDelNegocio, datos: DatosDelPedidoFallido): CorreoASalir {
  const { titulo, mensaje } = textoDelPedidoFallido(datos);
  const enlace = `https://${dueno.subdominio}.higestio.com/configuracion?pestana=sii`;
  return {
    para: dueno.correo,
    asunto: titulo,
    html:
      '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px">' +
      `<p><strong>${escapar(dueno.nombreNegocio)}</strong>: ${escapar(mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600">Revisar el pedido de folios</a></p>` +
      `<p style="color:#6a7281;font-size:13px">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      '</div>',
    texto: [`${dueno.nombreNegocio}: ${mensaje}`, '', 'Revísalo acá:', enlace].join('\n'),
  };
}

/** El nombre del negocio lo escribe el cliente y el motivo lo escribe el SII: van escapados. */
function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
