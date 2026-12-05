import { CorreoASalir } from '@shared/application/correo.port';

/**
 * LOS AVISOS DE QUE EL PLAN VENCE: el texto de la campanita y el correo al
 * dueño (O2-RF8). Mismas reglas de escritura que los correos de identidad: el
 * asunto dice qué pasa, el enlace va entero y visible, y se dice qué pasa si
 * no hace nada. En chileno, de tú, sin guiones.
 */

export interface DatosDelAviso {
  nombreNegocio: string;
  subdominio: string;
  /** `true` si lo que vence es la prueba; `false` si es lo pagado. */
  esPrueba: boolean;
  /** Días de calendario hasta que vence: 0 es hoy, negativo si ya pasó. */
  diasRestantes: number;
  vence: Date;
  graciaHasta: Date;
  /**
   * Desde cuándo, sin pagar, solo puede vender (lo pagado, desde el 02-11-2026).
   * `null` o ausente en prueba: la prueba no se pausa, vence.
   */
  pausaDesde?: Date | null;
  /** La tarjeta rebotó y la pasarela sigue reintentando: la gracia ya viene alargada. */
  reintentando?: boolean;
  /**
   * Los dos avisos de después de vencer lo pagado (29-11-2026, #159): el día
   * que pasa a solo vender y el día que pasa a modo consulta. Ausente en los
   * de antes de vencer y el día que vence.
   */
  etapa?: EtapaDelAviso;
}

export type EtapaDelAviso = 'solo_vender' | 'modo_consulta';

const FECHA_PARA_PERSONAS = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/** "martes 22 de septiembre", sin la coma que pone `Intl` después del día. */
export function fechaParaPersonas(instante: Date): string {
  const partes = new Map(FECHA_PARA_PERSONAS.formatToParts(instante).map((p) => [p.type, p.value]));
  return `${partes.get('weekday')} ${partes.get('day')} de ${partes.get('month')}`;
}

/** El título dice cuánto queda, que es lo único que importa a primera vista. */
export function tituloDelAviso({ esPrueba, diasRestantes, vence, etapa }: DatosDelAviso): string {
  if (etapa === 'solo_vender') return 'Tu plan venció: ahora solo puedes vender';
  if (etapa === 'modo_consulta') return 'Tu negocio pasó a modo consulta';
  const que = esPrueba ? 'Tu prueba' : 'Tu plan';
  if (diasRestantes < 0) return `${que} ${esPrueba ? 'terminó' : 'venció'} el ${fechaParaPersonas(vence)}`;
  if (diasRestantes === 0) return `${que} ${esPrueba ? 'termina' : 'vence'} hoy`;
  if (diasRestantes === 1) return `${que} ${esPrueba ? 'termina' : 'vence'} mañana`;
  return esPrueba ? `Te quedan ${diasRestantes} días de prueba` : `Tu plan vence en ${diasRestantes} días`;
}

export function mensajeDelAviso(datos: DatosDelAviso): string {
  const pausa = datos.esPrueba ? null : (datos.pausaDesde ?? null);
  if (datos.etapa === 'solo_vender') {
    return (
      `Tu plan venció el ${fechaParaPersonas(datos.vence)} y no se ha renovado. ` +
      `${pausa !== null ? `Desde el ${fechaParaPersonas(pausa)}` : 'Desde hoy'} solo puedes vender, emitir boletas y cobrar; ` +
      'productos, stock, compras y configuración esperan el pago. ' +
      `Después del ${fechaParaPersonas(datos.graciaHasta)} vas a poder mirar y bajar todo, pero no vender.`
    );
  }
  if (datos.etapa === 'modo_consulta') {
    return (
      `Tu plan venció el ${fechaParaPersonas(datos.vence)} y no se renovó: desde el ${fechaParaPersonas(datos.graciaHasta)} ` +
      'puedes mirar y bajar todo, pero no vender ni emitir boletas. Tus datos no se borran. ' +
      'Para volver a vender, renueva tu plan en Configuración, pestaña Plan.'
    );
  }
  if (datos.diasRestantes <= 0 && datos.reintentando === true) {
    return (
      `Tu tarjeta rechazó el cobro y lo seguimos intentando: puedes seguir vendiendo hasta el ${fechaParaPersonas(datos.graciaHasta)}. ` +
      (pausa !== null ? `Desde el ${fechaParaPersonas(pausa)}, eso sí, solo vas a poder vender. ` : '') +
      'Si cambias la tarjeta en Configuración, pestaña Plan, el cobro sale antes.'
    );
  }
  if (datos.diasRestantes <= 0 && pausa !== null) {
    return (
      `Tienes hasta el ${fechaParaPersonas(datos.graciaHasta)} para renovar tu plan, y tus boletas siguen saliendo hasta ese día. ` +
      `Desde el ${fechaParaPersonas(pausa)} solo vas a poder vender; después del ${fechaParaPersonas(datos.graciaHasta)}, mirar y bajar todo.`
    );
  }
  if (datos.diasRestantes <= 0) {
    return (
      `Tienes hasta el ${fechaParaPersonas(datos.graciaHasta)} para ${datos.esPrueba ? 'activar' : 'renovar'} tu plan; ` +
      'después vas a poder mirar y bajar todo, pero no vender.'
    );
  }
  return datos.esPrueba
    ? `Activa tu plan para seguir vendiendo después del ${fechaParaPersonas(datos.vence)}.`
    : `Renueva tu plan para seguir vendiendo después del ${fechaParaPersonas(datos.vence)}.`;
}

export function enlaceAlPlan(subdominio: string): string {
  return `https://${subdominio}.higestio.com/configuracion?pestana=plan`;
}

const CUERPO =
  'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a2231;max-width:520px;margin:0 auto;padding:24px';
const BOTON =
  'display:inline-block;background:#0070f3;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600';
const APAGADO = 'color:#6a7281;font-size:13px;line-height:1.6';

export function correoDeVencimientoDelPlan(para: string, datos: DatosDelAviso): CorreoASalir {
  const titulo = tituloDelAviso(datos);
  const mensaje = mensajeDelAviso(datos);
  const enlace = enlaceAlPlan(datos.subdominio);
  const negocio = escapar(datos.nombreNegocio);
  return {
    para,
    asunto: `${titulo} en HiGestio`,
    html:
      `<div style="${CUERPO}"><div style="font-size:20px;font-weight:800;letter-spacing:-.02em;margin-bottom:20px">hi<span style="color:#0070f3">gestio</span></div>` +
      `<p><strong>${escapar(titulo)}</strong> en <strong>${negocio}</strong>.</p>` +
      `<p>${escapar(mensaje)}</p>` +
      `<p style="margin:24px 0"><a href="${enlace}" style="${BOTON}">Activar mi plan</a></p>` +
      `<p style="${APAGADO}">O copia esta dirección en tu navegador:<br><span style="word-break:break-all">${enlace}</span></p>` +
      `<p style="${APAGADO}">Tus datos no se borran: aunque no actives el plan, vas a poder entrar a mirarlos y bajarlos. ` +
      `Si tienes dudas, escríbenos a contacto@higestio.com.</p></div>`,
    texto: [
      `${titulo} en ${datos.nombreNegocio}.`,
      '',
      mensaje,
      '',
      'Activa tu plan acá:',
      enlace,
      '',
      'Tus datos no se borran: aunque no actives el plan, vas a poder entrar a mirarlos y bajarlos.',
      'Si tienes dudas, escríbenos a contacto@higestio.com.',
    ].join('\n'),
  };
}

/** El nombre del negocio lo escribe el cliente: va escapado. */
function escapar(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
