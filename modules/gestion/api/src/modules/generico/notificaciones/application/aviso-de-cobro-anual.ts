import { CorreoASalir } from '@shared/application/correo.port';
import { DuenoDelNegocio } from './ports/dueno-del-negocio.port';
import { diaParaPersonas, nombreDelPlan } from './aviso-de-cobro-rechazado';

/**
 * EL AVISO DE QUE SE VIENE EL COBRO DEL AÑO (11-10-2026).
 *
 * Siete días antes de que la pasarela le cobre a la tarjeta el plan anual, el
 * dueño sabe qué día, cuánto y a qué tarjeta, y dónde cambiarla o cancelar si
 * no quiere seguir. Un cobro de un año entero no puede llegar de sorpresa. En
 * chileno, de tú, sin guiones. Mismo texto en la campana y en el correo.
 */

/** Lo que trae `suscripcion.cobro_anual_por_venir`. */
export interface DatosDeCobroAnual {
  plan: string;
  /** Lo que se va a cobrar, en pesos con IVA: el año entero. */
  monto: number;
  cobraEl: Date;
  ultimos4: string | null;
  /** El primer año, el que se cobra al terminar el mes gratis. */
  esElPrimero: boolean;
}

function pesos(monto: number): string {
  return `$${Math.round(monto).toLocaleString('es-CL')}`;
}

/** El título dice lo que viene y cuándo: es lo que se lee de reojo en la campana. */
export function tituloDelAvisoDeCobroAnual(datos: DatosDeCobroAnual): string {
  return datos.esElPrimero
    ? `Tu mes gratis termina el ${diaParaPersonas(datos.cobraEl)}`
    : `Tu plan anual se renueva el ${diaParaPersonas(datos.cobraEl)}`;
}

export function mensajeDelAvisoDeCobroAnual(datos: DatosDeCobroAnual): string {
  const tarjeta = datos.ultimos4 === null ? 'tu tarjeta' : `tu tarjeta terminada en ${datos.ultimos4}`;
  const que = datos.esElPrimero ? 'el primer año' : 'un año más';
  return (
    `Ese día se cobran ${pesos(datos.monto)} a ${tarjeta} por ${que} del plan ${nombreDelPlan(datos.plan)}. ` +
    'Si quieres cambiar la tarjeta o cancelar, hazlo antes en Configuración, pestaña Plan.'
  );
}

/** El título y el mensaje del aviso, iguales en la campana y en el correo. */
export function textoDelAvisoDeCobroAnual(datos: DatosDeCobroAnual): { titulo: string; mensaje: string } {
  return { titulo: tituloDelAvisoDeCobroAnual(datos), mensaje: mensajeDelAvisoDeCobroAnual(datos) };
}

const CUERPO =
  'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px';
const BOTON =
  'display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600';
const APAGADO = 'color:#6a7281;font-size:13px;line-height:1.6';

/** El mismo aviso por correo, con el enlace a la pestaña del plan. */
export function correoDeCobroAnual(dueno: DuenoDelNegocio, datos: DatosDeCobroAnual): CorreoASalir {
  const { titulo, mensaje } = textoDelAvisoDeCobroAnual(datos);
  const enlace = `https://${dueno.subdominio}.higestio.com/configuracion?pestana=plan`;
  return {
    para: dueno.correo,
    asunto: `${titulo} en HiGestio`,
    html:
      `<div style="${CUERPO}"><div style="font-size:20px;font-weight:800;letter-spacing:-.02em;margin-bottom:20px">hi<span style="color:#0070f3">gestio</span></div>` +
      `<p><strong>${escapar(titulo)}</strong> en <strong>${escapar(dueno.nombreNegocio)}</strong>.</p>` +
      `<p>${escapar(mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="${BOTON}">Ver mi plan</a></p>` +
      `<p style="${APAGADO}">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      `<p style="${APAGADO}">Si tienes dudas, escríbenos a contacto@higestio.com.</p></div>`,
    texto: [
      `${titulo} en ${dueno.nombreNegocio}.`,
      '',
      mensaje,
      '',
      'Tu plan está acá:',
      enlace,
      '',
      'Si tienes dudas, escríbenos a contacto@higestio.com.',
    ].join('\n'),
  };
}

/** El nombre del negocio lo escribe el cliente: va escapado. */
function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
