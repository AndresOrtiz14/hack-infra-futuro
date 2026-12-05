import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Adicionales } from '../../domain/value-objects/adicionales';

/**
 * EL ÚLTIMO COBRO QUE SÍ SALIÓ, sea de la tarjeta o anotado a mano.
 *
 * `cubreHasta` es el fin del período que ese pago pagó: si la tarjeta después
 * rebotó, ese es el día desde el que el negocio dejó de pagar, y es lo que la
 * consola necesita para saber desde cuándo viene el problema.
 */
export interface UltimoCobroDelNegocio {
  fecha: Date;
  monto: number;
  plan: string;
  cubreHasta: Date;
}

/** Lo que la consola necesita de un negocio para decidir qué hacer con él. */
export interface FichaDeNegocio {
  id: string;
  nombre: string;
  subdominio: string;
  rubro: string;
  plan: string;
  estado: CodigoEstadoTenant;
  creadoEl: Date;
  trialHasta: Date | null;
  pagadoHasta: Date | null;
  productos: number;
  /** Ventas que salieron del borrador. */
  ventas: number;
  ultimaVenta: Date | null;
  /** El de los datos del negocio o, si no hay, el del administrador. */
  correoDueno: string | null;
  correoConfirmado: boolean;
  /** `null` si nunca pagó nada. */
  ultimoCobro: UltimoCobroDelNegocio | null;
  /**
   * Lo que tiene sumado al plan hoy (#157): la consola los enciende a mano.
   * Opcional para no obligar a cada ficha de prueba a nombrarlo: ausente es
   * sin adicionales.
   */
  adicionales?: Adicionales;
}

/**
 * TODOS LOS NEGOCIOS DE LA PLATAFORMA, CRUZANDO NEGOCIOS A PROPÓSITO (O4-RF1).
 *
 * Es la única lectura del sistema que no se acota al negocio de la sesión, y
 * por eso lo dice en el nombre del método. Solo la llama la consola de la
 * plataforma, detrás de `PlataformaGuard`.
 */
export abstract class NegociosDeLaPlataformaPort {
  abstract listarCruzandoNegocios(): Promise<FichaDeNegocio[]>;
}
