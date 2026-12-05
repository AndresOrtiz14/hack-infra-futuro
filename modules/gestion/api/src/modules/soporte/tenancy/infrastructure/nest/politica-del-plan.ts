import { DIAS_DE_GRACIA_DE_LO_PAGADO, DIAS_HASTA_LA_PAUSA } from '../../domain/vigencia-del-plan';

/**
 * LAS PERILLAS DEL PLAN, leídas del entorno en cada uso.
 *
 * Se leen cada vez y no al arrancar: son interruptores de emergencia, y un
 * interruptor que pide reiniciar el servicio para surtir efecto no es de
 * emergencia. Leer una variable cuesta nada.
 */

/**
 * Si el negocio sin plan vigente deja de poder escribir (`PLAN_EXIGIR_VIGENCIA`).
 *
 * Encendido por defecto: solo `false` lo apaga. Es el interruptor de emergencia
 * de O2-RF5: si el guard deja sin vender a alguien que no debía, se apaga desde
 * las variables del servicio sin desplegar código. Cualquier otro valor, un
 * tipeo incluido, lo deja encendido, que es lo que se decidió.
 */
export function exigirVigenciaDelPlan(): boolean {
  return (process.env.PLAN_EXIGIR_VIGENCIA ?? '').trim().toLowerCase() !== 'false';
}

/**
 * Días de gracia de la prueba por defecto: los de la decisión D1. Siguen en 3
 * aunque la prueba pasó a un mes (02-11-2026): un mes ya alcanza para decidir,
 * y estos días son para el fin de semana o la tarjeta que se olvidó, no una
 * segunda prueba. Los 30 de gracia son para el que ya pagó.
 */
export const DIAS_DE_GRACIA_POR_DEFECTO = 3;

/**
 * Cuántos días puede seguir vendiendo un negocio después de que vence su
 * PRUEBA (`PLAN_DIAS_DE_GRACIA`). Lo pagado tiene los suyos
 * (`diasDeGraciaDeLoPagado`).
 *
 * Un valor que no se entiende cae al de por defecto y no a cero: con cero, un
 * error de tipeo en la variable dejaría a todos los negocios vencidos sin un
 * solo día de gracia.
 */
export function diasDeGraciaDelPlan(): number {
  const crudo = (process.env.PLAN_DIAS_DE_GRACIA ?? '').trim();
  if (crudo === '') return DIAS_DE_GRACIA_POR_DEFECTO;
  const dias = Number(crudo);
  return Number.isInteger(dias) && dias >= 0 && dias <= 60 ? dias : DIAS_DE_GRACIA_POR_DEFECTO;
}

/** Días que se suman a la gracia mientras la pasarela sigue reintentando el cobro. */
export const DIAS_EXTRA_CON_REINTENTO_POR_DEFECTO = 7;

/**
 * Cuántos días más de gracia tiene un negocio cuya tarjeta rebotó y la pasarela
 * sigue reintentando (`PLAN_DIAS_EXTRA_CON_REINTENTO`). Mismo criterio que
 * `diasDeGraciaDelPlan`: lo que no se entiende cae al de por defecto.
 */
export function diasExtraConReintento(): number {
  const crudo = (process.env.PLAN_DIAS_EXTRA_CON_REINTENTO ?? '').trim();
  if (crudo === '') return DIAS_EXTRA_CON_REINTENTO_POR_DEFECTO;
  const dias = Number(crudo);
  return Number.isInteger(dias) && dias >= 0 && dias <= 30 ? dias : DIAS_EXTRA_CON_REINTENTO_POR_DEFECTO;
}

/** Un número entero entre 0 y `tope` desde la variable, o el de por defecto. */
function diasDesdeLaVariable(nombre: string, porDefecto: number, tope: number): number {
  const crudo = (process.env[nombre] ?? '').trim();
  if (crudo === '') return porDefecto;
  const dias = Number(crudo);
  return Number.isInteger(dias) && dias >= 0 && dias <= tope ? dias : porDefecto;
}

/**
 * Cuántos días sigue vendiendo un negocio que PAGÓ y no renovó
 * (`PLAN_DIAS_DE_GRACIA_PAGADO`, por defecto 30). Mismo criterio que la de la
 * prueba: lo que no se entiende cae al de por defecto, nunca a cero.
 */
export function diasDeGraciaDeLoPagado(): number {
  return diasDesdeLaVariable('PLAN_DIAS_DE_GRACIA_PAGADO', DIAS_DE_GRACIA_DE_LO_PAGADO, 90);
}

/**
 * Desde qué día sin pagar el negocio solo puede vender
 * (`PLAN_DIAS_HASTA_LA_PAUSA`, por defecto 15).
 */
export function diasHastaLaPausa(): number {
  return diasDesdeLaVariable('PLAN_DIAS_HASTA_LA_PAUSA', DIAS_HASTA_LA_PAUSA, 90);
}
