import { moduloDelCatalogo, planAlcanza } from '@shared/domain/catalogo-modulos';

/** Lo que el negocio contrató y tiene encendido, visto desde identidad. */
export interface AlcanceDelNegocio {
  /** El código del plan (`inicio`, `pyme`, `pro`). */
  plan: string;
  /** Las claves encendidas en Configuración, o `null` si no se sabe. */
  modulosActivos: readonly string[] | null;
}

/**
 * EL PLAN Y LOS MÓDULOS DEL NEGOCIO, para el guard de módulos.
 *
 * Es un puerto por la razón de siempre: identidad no depende de tenancy, depende
 * de un contrato. Lo pregunta `ModuloGuard` en cada pedido, así que quien lo
 * cumpla tiene que contestar sin ir a la base cada vez.
 *
 * `null` es "no sé": el negocio no está en la tabla o la base no contestó. El
 * guard decide entonces solo con lo otorgado a la persona, como antes.
 */
export abstract class AlcanceDelNegocioPort {
  abstract alcanceDe(tenantId: string): Promise<AlcanceDelNegocio | null>;
}

/** ¿El módulo está en el plan del negocio? Sin alcance conocido, se cuenta que sí. */
export function estaEnElPlan(alcance: AlcanceDelNegocio | null, clave: string): boolean {
  if (alcance === null) return true;
  const modulo = moduloDelCatalogo(clave);
  return modulo !== null && planAlcanza(alcance.plan, modulo.planMinimo);
}

/**
 * ¿Está encendido en su Configuración? Los que no se pueden apagar (Resumen,
 * Ventas, Configuración) cuentan siempre como encendidos, estén o no en la
 * lista guardada: sin Configuración no habría cómo volver a encender nada.
 */
export function estaEncendido(alcance: AlcanceDelNegocio | null, clave: string): boolean {
  if (alcance === null || alcance.modulosActivos === null) return true;
  if (moduloDelCatalogo(clave)?.apagable === false) return true;
  return alcance.modulosActivos.includes(clave);
}

/**
 * ¿El negocio usa ese módulo? En el plan Y encendido: lo mismo que mira el
 * candado en cada pedido, para lo que se aplica solo sin pasar por una ruta
 * del módulo (las promociones al cobrar, 24-10-2026).
 */
export function elNegocioUsaElModulo(alcance: AlcanceDelNegocio | null, clave: string): boolean {
  return estaEnElPlan(alcance, clave) && estaEncendido(alcance, clave);
}
