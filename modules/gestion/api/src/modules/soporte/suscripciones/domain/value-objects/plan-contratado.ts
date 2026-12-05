import {
  PeriodicidadInvalidaException,
  PlanDeCobroInvalidoException,
  PlanNoSeOfreceException,
  ProveedorDeCobroInvalidoException,
} from '../../suscripciones.exceptions';

/**
 * Los planes que se pueden pagar con tarjeta: los que se venden hoy.
 *
 * Desde el 08-11-2026 hay uno solo, con todo; su código sigue siendo `inicio`
 * porque ese es el plan en que ya hay gente suscrita en Flow. Pro dejó de
 * ofrecerse: el negocio que ya estaba en Pro sigue operando igual (eso lo decide tenancy), pero nadie lo
 * puede pagar ni contratar de nuevo.
 *
 * Repite la lista de `tenancy` (`PLANES_EN_VENTA`) a propósito: el dominio de un
 * módulo no importa a otro (CLAUDE.md), y lo que se cobra tiene que poder
 * validarse acá sin preguntarle a nadie. Un test de infraestructura compara las
 * dos listas, así que si tenancy vuelve a vender un plan, ese test avisa.
 */
export type PlanContratado = 'inicio';

export const PLANES_CONTRATABLES: readonly PlanContratado[] = ['inicio'];

/** Pyme ya no se vende, pero un front de antes lo puede mandar: es el plan único. */
export const PLANES_QUE_SE_RECIBEN: readonly string[] = ['inicio', 'pyme'];

/** Los que existieron y ya no se venden: pedirlos tiene su propio error, más claro que "no existe". */
const PLANES_RETIRADOS: readonly string[] = ['pro'];

export function planContratado(codigo: string): PlanContratado {
  if (codigo === 'pyme') return 'inicio';
  if (PLANES_CONTRATABLES.includes(codigo as PlanContratado)) {
    return codigo as PlanContratado;
  }
  if (PLANES_RETIRADOS.includes(codigo)) {
    throw new PlanNoSeOfreceException();
  }
  throw new PlanDeCobroInvalidoException(codigo);
}

/**
 * CADA CUÁNTO SE COBRA: todos los meses, o una vez al año (desde el 11-10-2026).
 *
 * El anual cuesta diez meses y, la primera vez, parte con un mes gratis. Los
 * montos y los días gratis no viven acá: son política comercial de tenancy y
 * llegan por `TarifasPort`.
 */
export type Periodicidad = 'mensual' | 'anual';

export const PERIODICIDADES: readonly Periodicidad[] = ['mensual', 'anual'];

export function periodicidad(codigo: string): Periodicidad {
  if (!PERIODICIDADES.includes(codigo as Periodicidad)) {
    throw new PeriodicidadInvalidaException(codigo);
  }
  return codigo as Periodicidad;
}

/**
 * Quién cobra. `simulada` existe para desarrollo y pruebas: sus suscripciones
 * no son de nadie en el mundo real, y por eso una fila simulada nunca se mezcla
 * con una de Flow (ver `Suscripcion.contratarDeNuevo`).
 */
export type ProveedorDeCobro = 'flow' | 'simulada';

export function proveedorDeCobro(codigo: string): ProveedorDeCobro {
  if (codigo !== 'flow' && codigo !== 'simulada') {
    throw new ProveedorDeCobroInvalidoException(codigo);
  }
  return codigo;
}

/** Lo único que guardamos de la tarjeta: la marca y los últimos 4 (O3-RN2). */
export interface Tarjeta {
  marca: string;
  ultimos4: string;
}
