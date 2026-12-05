import { CorreoASalir } from '@shared/application/correo.port';
import { DuenoDelNegocio } from './ports/dueno-del-negocio.port';

/**
 * EL AVISO DE QUE LA TARJETA RECHAZÓ EL COBRO DEL PLAN (O3-CA3).
 *
 * Le habla al dueño y dice las tres cosas que necesita: qué pasó, hasta cuándo
 * puede seguir trabajando y dónde cambiar la tarjeta. En chileno, de tú, sin
 * guiones. Mismo texto en la campana y en el correo.
 */

/** Lo que trae `suscripcion.cobro_rechazado`. */
export interface DatosDeCobroRechazado {
  plan: string;
  /** Lo que se intentó cobrar, en pesos. `null` si la pasarela no lo dice. */
  monto: number | null;
  /** Los últimos cuatro de la tarjeta que rebotó, si los sabemos. */
  ultimos4: string | null;
  /** Hasta cuándo cubre lo que ya se pagó. `null` si nunca se cobró nada. */
  cubiertoHasta: Date | null;
  /** Si el cobro era el del mes o el del año. Sin dato, mensual: así era todo antes del 11-10-2026. */
  periodicidad?: 'mensual' | 'anual';
  /** Qué no se pudo cobrar. Sin dato, el plan: así era todo antes de los adicionales. */
  concepto?: 'plan' | 'adicionales';
}

/** Como lo nombra el comerciante, no como lo guarda la base. */
const NOMBRE_DEL_PLAN: Record<string, string> = { inicio: 'HiGestio', pyme: 'HiGestio', pro: 'Pro' };

const FECHA_PARA_PERSONAS = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/**
 * "martes 22 de septiembre", sin la coma que pone `Intl` después del día, y en
 * hora de Chile: un cobro rechazado a las 21:00 en Chile es de mañana en UTC.
 */
export function diaParaPersonas(instante: Date): string {
  const partes = new Map(FECHA_PARA_PERSONAS.formatToParts(instante).map((p) => [p.type, p.value]));
  return `${partes.get('weekday')} ${partes.get('day')} de ${partes.get('month')}`;
}

export function nombreDelPlan(plan: string): string {
  return NOMBRE_DEL_PLAN[plan] ?? plan;
}

/** El título dice lo que pasó y nada más: es lo que se lee de reojo en la campana. */
export function tituloDelAvisoDeCobroRechazado(datos: DatosDeCobroRechazado): string {
  if (datos.concepto === 'adicionales') {
    return datos.ultimos4 === null
      ? 'No pudimos cobrar tus adicionales'
      : `No pudimos cobrar tus adicionales a la tarjeta terminada en ${datos.ultimos4}`;
  }
  return datos.ultimos4 === null
    ? 'No pudimos cobrar tu plan'
    : `No pudimos cobrar tu plan a la tarjeta terminada en ${datos.ultimos4}`;
}

export function mensajeDelAvisoDeCobroRechazado(datos: DatosDeCobroRechazado): string {
  const monto = datos.monto === null ? '' : ` de $${Math.round(datos.monto).toLocaleString('es-CL')}`;
  if (datos.concepto === 'adicionales') {
    return (
      `El cobro mensual${monto} de tus adicionales lo rechazó tu tarjeta, así que tus adicionales quedaron en cero. ` +
      'No sacamos a nadie ni cerramos ningún local, pero no puedes crear más. ' +
      'Revisa la tarjeta y vuelve a sumarlos en Configuración, pestaña Plan.'
    );
  }
  const hasta =
    datos.cubiertoHasta === null
      ? 'Tu plan sigue andando por ahora, pero se corta si el cobro no sale.'
      : `Tu plan está pagado hasta el ${diaParaPersonas(datos.cubiertoHasta)}, y después pasa a modo consulta: ` +
        'vas a poder mirar y bajar todo, pero no vender.';
  return (
    `El cobro ${datos.periodicidad === 'anual' ? 'anual' : 'mensual'}${monto} del plan ${nombreDelPlan(datos.plan)} lo rechazó tu tarjeta. ${hasta} ` +
    'Cambia la tarjeta en Configuración, pestaña Plan, y el cobro se vuelve a intentar solo.'
  );
}

/** El título y el mensaje del aviso, iguales en la campana y en el correo. */
export function textoDelAvisoDeCobroRechazado(datos: DatosDeCobroRechazado): { titulo: string; mensaje: string } {
  return {
    titulo: tituloDelAvisoDeCobroRechazado(datos),
    mensaje: mensajeDelAvisoDeCobroRechazado(datos),
  };
}

const CUERPO =
  'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px';
const BOTON =
  'display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600';
const APAGADO = 'color:#6a7281;font-size:13px;line-height:1.6';

/** El mismo aviso por correo, con el enlace a la pestaña donde se cambia la tarjeta. */
export function correoDeCobroRechazado(dueno: DuenoDelNegocio, datos: DatosDeCobroRechazado): CorreoASalir {
  const { titulo, mensaje } = textoDelAvisoDeCobroRechazado(datos);
  const enlace = `https://${dueno.subdominio}.higestio.com/configuracion?pestana=plan`;
  return {
    para: dueno.correo,
    asunto: `${titulo} en HiGestio`,
    html:
      `<div style="${CUERPO}"><div style="font-size:20px;font-weight:800;letter-spacing:-.02em;margin-bottom:20px">hi<span style="color:#0070f3">gestio</span></div>` +
      `<p><strong>${escapar(titulo)}</strong> en <strong>${escapar(dueno.nombreNegocio)}</strong>.</p>` +
      `<p>${escapar(mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="${BOTON}">Cambiar mi tarjeta</a></p>` +
      `<p style="${APAGADO}">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      `<p style="${APAGADO}">Si tienes dudas, escríbenos a contacto@higestio.com.</p></div>`,
    texto: [
      `${titulo} en ${dueno.nombreNegocio}.`,
      '',
      mensaje,
      '',
      'Cámbiala acá:',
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
