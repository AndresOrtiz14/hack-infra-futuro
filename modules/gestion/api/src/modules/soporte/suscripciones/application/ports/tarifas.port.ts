import { Periodicidad, PlanContratado } from '../../domain/value-objects/plan-contratado';
import { CantidadesDeAdicionales } from './adicionales-del-negocio.port';
import { LineaDeAdicional } from './pasarela-de-cobro.port';

/**
 * Cuánto cuesta cada plan, en pesos con IVA, y desde cuándo cobra el anual.
 *
 * El monto que se cobra sale SIEMPRE del backend (O3-RN3), y de una sola fuente
 * (O2-RF7): este puerto no la duplica, la lee. Lo mismo el mes gratis del
 * anual: es política comercial, y vive al lado de los precios.
 */
export abstract class TarifasPort {
  /** Lo que se cobra cada vez: un mes, o un año entero. */
  abstract monto(plan: PlanContratado, periodicidad: Periodicidad): number;

  /**
   * El día del primer cobro del anual con su mes gratis, para un negocio cuya
   * prueba va (o fue) hasta `pruebaHasta`.
   */
  abstract finDelMesGratis(pruebaHasta: Date | null, ahora: Date): Date;

  /** Lo que suman al mes esas cantidades, con IVA incluido. */
  abstract mensualDeAdicionales(cantidades: CantidadesDeAdicionales): number;

  /** Las mismas cantidades como líneas de la suscripción, una por tipo y precio. */
  abstract lineasDeAdicionales(cantidades: CantidadesDeAdicionales): LineaDeAdicional[];
}
