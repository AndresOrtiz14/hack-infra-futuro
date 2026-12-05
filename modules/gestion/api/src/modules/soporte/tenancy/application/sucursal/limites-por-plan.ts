import { Adicionales, SIN_ADICIONALES } from '../../domain/value-objects/adicionales';
import { CodigoPlan } from '../../domain/value-objects/plan.vo';

/**
 * LO QUE TRAE EL PLAN Y LO QUE SUMAN LOS ADICIONALES, en un solo lugar.
 *
 * Vive en application y NO en el dominio a propósito: es política comercial. El
 * día que cambie un número, se cambia acá y el dominio no se entera.
 *
 * Desde el 08-11-2026 hay un solo plan: 1 sucursal y 2 personas, y lo demás se
 * suma. Cada sucursal adicional trae 2 personas; el pack trae 3 (25-11-2026, antes 5).
 *
 * `Infinity` es "sin tope", no un número grande. Pro dejó de venderse pero el
 * negocio que lo tenía sigue igual. Pyme ya no existe en la base: se deja con
 * los topes del plan único solo porque el tipo todavía lo nombra.
 */
export interface LimitesPlan {
  sucursales: number;
  usuarios: number;
}

export const PERSONAS_POR_SUCURSAL_ADICIONAL = 2;
export const PERSONAS_POR_PACK = 3;

const LIMITES_POR_PLAN: Record<CodigoPlan, LimitesPlan> = {
  inicio: { sucursales: 1, usuarios: 2 },
  pyme: { sucursales: 1, usuarios: 2 },
  pro: { sucursales: Infinity, usuarios: Infinity },
};

/** Lo que el negocio puede tener hoy: lo del plan más lo que sumó. */
export function limitesDe(plan: CodigoPlan, adicionales: Adicionales = SIN_ADICIONALES): LimitesPlan {
  const base = LIMITES_POR_PLAN[plan];
  return {
    sucursales: base.sucursales + adicionales.sucursales,
    usuarios:
      base.usuarios +
      adicionales.sucursales * PERSONAS_POR_SUCURSAL_ADICIONAL +
      adicionales.usuarios +
      adicionales.packs * PERSONAS_POR_PACK,
  };
}
