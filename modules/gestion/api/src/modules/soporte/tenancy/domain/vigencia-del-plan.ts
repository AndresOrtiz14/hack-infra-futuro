import { diaChileno } from '@shared/domain/dia-chileno';
import { EstadoTenant } from './value-objects/estado-tenant.vo';

/** El aviso que ve el negocio arriba de todo (O2-RF9). */
export type AvisoDelPlan = 'por_vencer' | 'en_gracia' | 'en_pausa' | 'vencido' | 'suspendido' | 'cobro_fallido';

/** Desde cuántos días antes de vencer se avisa (O2-RF8). */
export const DIAS_DE_AVISO_PREVIO = 7;

/**
 * LO PAGADO TIENE 30 DÍAS DE GRACIA, Y LA PRUEBA 3 (02-11-2026, Danilo).
 *
 * Con 3 días, un negocio que pagaba quedaba sin vender ni emitir boletas antes
 * de que Flow terminara de reintentar el cobro, y sin boleta queda expuesto
 * ante el SII (no otorgarla tiene multa y puede llevar a clausura). Bsale
 * espera 16 días y Relbase 30. La prueba sigue en 3: es gratis, y alargarla
 * sería regalar el plan.
 */
export const DIAS_DE_GRACIA_DE_LO_PAGADO = 30;

/**
 * DESDE EL DÍA 15 SIN PAGAR, SOLO SE VENDE. Vender, emitir, cobrar, la caja y
 * el fiado siguen; lo demás (productos, stock, compras, configuración) espera
 * el pago. Así el aviso se hace sentir sin dejar a nadie sin boleta antes del
 * día 30.
 */
export const DIAS_HASTA_LA_PAUSA = 15;

export interface VigenciaDelPlan {
  /** Hasta cuándo va lo que tiene: la prueba si está probando, lo pagado si pagó. `null` = no vence. */
  vence: Date | null;
  /** Hasta cuándo puede seguir vendiendo sin pagar: `vence` más los días de gracia. */
  graciaHasta: Date | null;
  /** Días de calendario chileno hasta `vence`: 0 es hoy, negativo si ya pasó. */
  diasRestantes: number | null;
  /** Desde cuándo, sin pagar, solo puede vender. Solo lo pagado tiene pausa: `null` en prueba. */
  pausaDesde: Date | null;
  puedeOperar: boolean;
  /** Puede vender, pero lo que no es vender espera el pago (`pausaDesde` ya pasó). */
  soloVender: boolean;
  aviso: AvisoDelPlan | null;
}

export interface DatosDeVigencia {
  estado: EstadoTenant;
  trialHasta: Date | null;
  pagadoHasta: Date | null;
}

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * EN QUÉ ESTÁ EL PLAN DE UN NEGOCIO, en una sola regla que usan la pantalla,
 * el barrido diario y la consola.
 *
 * Lo que decide si PUEDE VENDER es el estado, no la fecha: el que pasa a modo
 * consulta es el barrido diario, cuando la gracia ya pasó (O2-RF2). Así un
 * error de reloj no deja a nadie sin vender a media tarde, y lo que se ve en
 * pantalla es lo mismo que hace valer el servidor.
 *
 * UN NEGOCIO ACTIVO SIN "PAGADO HASTA" NO VENCE (D6): es don Claudio y toda
 * activación antigua. Su fecha de prueba vieja no cuenta para nada.
 *
 * `cobroFallido` y `renuevaSolo` los sabe la pasarela: con una suscripción
 * activa no se avisa "por vencer", porque el cargo lo hace ella. Tampoco en
 * prueba: es el mes gratis del plan anual, y su primer cobro también.
 */
export function vigenciaDelPlan(
  datos: DatosDeVigencia,
  ahora: Date,
  diasDeGracia: number,
  pasarela: { cobroFallido: boolean; renuevaSolo: boolean } = { cobroFallido: false, renuevaSolo: false },
  diasHastaLaPausa: number = DIAS_HASTA_LA_PAUSA,
): VigenciaDelPlan {
  const { estado } = datos;
  const vence = fechaQueVence(datos);
  const graciaHasta = vence === null ? null : new Date(vence.getTime() + diasDeGracia * MS_POR_DIA);
  const diasRestantes = vence === null ? null : diasDeCalendarioEntre(ahora, vence);
  const puedeOperar = !estado.esSoloLectura() && !estado.esSuspendido();
  const pausaDesde = fechaDeLaPausa(datos, diasHastaLaPausa);
  const soloVender = puedeOperar && pausaDesde !== null && ahora.getTime() >= pausaDesde.getTime();

  return { vence, graciaHasta, diasRestantes, pausaDesde, puedeOperar, soloVender, aviso: avisoPara() };

  function avisoPara(): AvisoDelPlan | null {
    if (estado.esSuspendido()) return 'suspendido';
    if (estado.esSoloLectura()) return 'vencido';
    if (soloVender) return 'en_pausa';
    if (pasarela.cobroFallido) return 'cobro_fallido';
    if (vence === null || diasRestantes === null) return null;
    if (ahora.getTime() >= vence.getTime()) return 'en_gracia';
    // En prueba también: el que eligió el plan anual tiene el primer cobro el
    // día que termina su mes gratis, y lo va a hacer la pasarela.
    const renuevaSolo = pasarela.renuevaSolo && (estado.esActivo() || estado.esTrial());
    if (!renuevaSolo && diasRestantes <= DIAS_DE_AVISO_PREVIO) return 'por_vencer';
    return null;
  }
}

/**
 * LOS DÍAS DE GRACIA QUE LE TOCAN A ESTE NEGOCIO: los de lo pagado si alguna
 * vez pagó (activo, o en modo consulta con `pagadoHasta`), los de la prueba si
 * no. A la prueba se le suman los días de reintento (el primer cobro del plan
 * anual cae al terminar el mes gratis); a lo pagado no, porque sus 30 días ya
 * cubren los reintentos de la pasarela.
 */
export function diasDeGraciaDelNegocio(
  datos: Pick<DatosDeVigencia, 'estado' | 'pagadoHasta'>,
  gracia: { prueba: number; loPagado: number; extraConReintento: number },
  cobroFallido: boolean,
): number {
  const pago = datos.pagadoHasta !== null && (datos.estado.esActivo() || datos.estado.esSoloLectura());
  if (pago) return gracia.loPagado;
  return cobroFallido ? gracia.prueba + gracia.extraConReintento : gracia.prueba;
}

/**
 * Desde cuándo un negocio que pagó y no renovó solo puede vender: lo pagado
 * más `diasHastaLaPausa`. `null` para el que no tiene esa pausa: en prueba
 * (la prueba no se pausa, vence) y el activo sin `pagadoHasta` (D6).
 */
export function fechaDeLaPausa(
  { estado, pagadoHasta }: Pick<DatosDeVigencia, 'estado' | 'pagadoHasta'>,
  diasHastaLaPausa: number,
): Date | null {
  if (!estado.esActivo() || pagadoHasta === null) return null;
  return new Date(pagadoHasta.getTime() + diasHastaLaPausa * MS_POR_DIA);
}

/**
 * Qué fecha manda según el estado. En prueba, la de la prueba. Activo, lo
 * pagado (y si nunca pagó por acá, nada). En modo consulta o suspendido, la que
 * se venció: lo pagado si alguna vez pagó, si no la prueba.
 */
function fechaQueVence({ estado, trialHasta, pagadoHasta }: DatosDeVigencia): Date | null {
  if (estado.esTrial()) return trialHasta;
  if (estado.esActivo()) return pagadoHasta;
  return pagadoHasta ?? trialHasta;
}

/**
 * Días de calendario en Chile entre dos instantes, y no horas divididas por
 * 24: una prueba que vence el jueves a las 09:00 "vence en 1 día" el miércoles
 * a las 23:00, aunque falten diez horas.
 */
export function diasDeCalendarioEntre(desde: Date, hasta: Date): number {
  const inicio = Date.parse(`${diaChileno(desde)}T00:00:00Z`);
  const fin = Date.parse(`${diaChileno(hasta)}T00:00:00Z`);
  return Math.round((fin - inicio) / MS_POR_DIA);
}
