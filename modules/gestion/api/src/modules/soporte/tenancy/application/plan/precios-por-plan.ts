import { Adicionales } from '../../domain/value-objects/adicionales';
import { CodigoPlan, Plan } from '../../domain/value-objects/plan.vo';
import { PlanNoSeOfreceException } from '../../tenancy.exceptions';

/**
 * LOS PLANES QUE SE VENDEN HOY, del más chico al más grande.
 *
 * Desde el 08-11-2026 hay uno solo, con todo. Su código sigue siendo `inicio`
 * porque ese es el plan en que ya hay gente suscrita en Flow. Pro dejó de ofrecerse, pero NO
 * dejó de existir: el dominio lo sigue aceptando (el `Plan`, sus topes y su
 * catálogo de módulos), porque un negocio que ya estaba en Pro sigue operando
 * igual. Lo que ya no puede nadie es ELEGIRLO: ni al registrarse, ni al probar,
 * ni al pagar, ni desde la consola.
 *
 * El orden importa: `planQueSigue` invita a subir al que viene después.
 */
export const PLANES_EN_VENTA = ['inicio'] as const satisfies readonly CodigoPlan[];
export type PlanEnVenta = (typeof PLANES_EN_VENTA)[number];

/**
 * LO QUE TODAVÍA PUEDE LLEGAR DE AFUERA. Pyme ya no se vende, pero un enlace
 * guardado o el front de antes, durante el despliegue, lo siguen mandando: se
 * recibe y se entiende como el plan único.
 */
export const PLANES_QUE_SE_RECIBEN = ['inicio', 'pyme'] as const;

/**
 * CUÁNTO CUESTA CADA PLAN AL MES, en pesos con IVA incluido (O2-RF7).
 *
 * Es la ÚNICA fuente de la que sale un cobro: el monto nunca viene del
 * navegador (O3-RN3). La landing muestra los suyos y tiene su propio test que
 * los compara con estos; si se cambia uno, se cambian los dos en el mismo día.
 *
 * Solo los planes en venta tienen precio: un plan retirado no se cobra.
 *
 * Vive en application, al lado de los topes (`limites-por-plan.ts`), por lo
 * mismo que ellos: es política comercial, no una regla del negocio del
 * comerciante.
 */
export const PRECIOS_POR_PLAN: Readonly<Record<PlanEnVenta, number>> = {
  inicio: 39_990,
};

/**
 * CUÁNTO CUESTA CADA ADICIONAL AL MES, con IVA incluido (08-11-2026). Se pagan
 * por mes también cuando el plan se paga por año.
 */
export const PRECIOS_ADICIONALES = { sucursal: 19_990, usuario: 2_000, packDeUsuarios: 5_000 } as const;

/** Lo que suman al mes las cantidades que el negocio tiene contratadas. */
export function montoMensualDeAdicionales(a: Adicionales): number {
  return (
    a.sucursales * PRECIOS_ADICIONALES.sucursal +
    a.usuarios * PRECIOS_ADICIONALES.usuario +
    a.packs * PRECIOS_ADICIONALES.packDeUsuarios
  );
}

/**
 * CUÁNTO CUESTA CADA PLAN PAGADO POR AÑO, en pesos con IVA incluido.
 *
 * Diez meses por doce: dos meses gratis. Lo decidió Danilo el 11-10-2026. Va
 * escrito y no calculado a propósito, igual que el mensual: es lo que se le
 * cobra a la tarjeta, y un test clava que siga siendo diez veces el mensual.
 */
export const PRECIOS_ANUALES_POR_PLAN: Readonly<Record<PlanEnVenta, number>> = {
  inicio: 399_900,
};

/**
 * LOS DÍAS GRATIS CON QUE PARTE EL PLAN ANUAL, la primera vez (11-10-2026).
 *
 * Solo para el que nunca activó un plan: está probando, o se le venció la
 * prueba sin pagar. El que ya pagaba y se pasa a anual no los recibe.
 */
export const DIAS_GRATIS_DEL_ANUAL = 30;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * HASTA CUÁNDO VA EL MES GRATIS DEL ANUAL, o sea el día del primer cobro.
 *
 * Se cuenta desde el fin de la prueba si todavía le quedan días, y si no desde
 * hoy: elegir el anual el primer día no le hace perder los días de prueba que
 * le quedaban. Si contara desde hoy, convendría esperar al último día para
 * decidir, que es justo lo contrario de lo que se quiere.
 */
export function finDelMesGratis(pruebaHasta: Date | null, ahora: Date): Date {
  const desde = pruebaHasta !== null && pruebaHasta.getTime() > ahora.getTime() ? pruebaHasta : ahora;
  return new Date(desde.getTime() + DIAS_GRATIS_DEL_ANUAL * MS_POR_DIA);
}

/** Cómo se llama cada plan cuando se le habla a una persona. */
const NOMBRE_DEL_PLAN: Readonly<Record<CodigoPlan, string>> = {
  inicio: 'HiGestio',
  pyme: 'HiGestio',
  pro: 'Pro',
};

/**
 * "Pyme", no "pyme": el código es para el sistema, el nombre para la persona.
 * Un código que no se conoce sale tal cual, con mayúscula.
 */
export function nombreDelPlan(codigo: string): string {
  return NOMBRE_DEL_PLAN[codigo as CodigoPlan] ?? codigo.charAt(0).toUpperCase() + codigo.slice(1);
}

export function estaEnVenta(plan: string): plan is PlanEnVenta {
  return (PLANES_EN_VENTA as readonly string[]).includes(plan);
}

/**
 * El precio de un plan. Recibe cualquier plan a propósito, para que quien lo
 * llame con uno que ya no se vende reciba `PlanNoSeOfreceException` en vez de un
 * monto: un plan retirado no tiene precio.
 */
export function precioDe(plan: CodigoPlan): number {
  if (!estaEnVenta(plan)) {
    throw new PlanNoSeOfreceException();
  }
  return PRECIOS_POR_PLAN[plan];
}

/** El precio de un plan pagado por año. Igual que `precioDe`: un plan retirado no tiene precio. */
export function precioAnualDe(plan: CodigoPlan): number {
  if (!estaEnVenta(plan)) {
    throw new PlanNoSeOfreceException();
  }
  return PRECIOS_ANUALES_POR_PLAN[plan];
}

/**
 * EL PLAN QUE ALGUIEN ELIGIÓ, SOLO SI SE VENDE.
 *
 * Es la puerta de todo lo que deja elegir un plan (probar otro, pagarlo,
 * activarlo o cambiarlo desde la consola). Un código que no existe lanza
 * `PlanInvalidoException`, como siempre; uno que existe y ya no se vende,
 * `PlanNoSeOfreceException` (400).
 */
export function planEnVenta(codigo: string): Plan {
  if (codigo === 'pyme') return Plan.INICIO;
  const plan = Plan.desdeCodigo(codigo);
  if (!estaEnVenta(plan.codigo)) {
    throw new PlanNoSeOfreceException();
  }
  return plan;
}

/**
 * El plan que viene después, para invitar a subir cuando se llega a un tope.
 * `null` cuando no hay uno más grande en venta: a Pyme ya no le sigue ninguno,
 * y a un negocio en un plan retirado tampoco se le ofrece nada.
 */
export function planQueSigue(plan: CodigoPlan): string | null {
  if (!estaEnVenta(plan)) return null;
  const siguiente = PLANES_EN_VENTA[PLANES_EN_VENTA.indexOf(plan) + 1];
  return siguiente === undefined ? null : NOMBRE_DEL_PLAN[siguiente];
}
