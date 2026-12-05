import { nombreDelPlan, type MedioDelCobro, type PagoDelPlan } from '../api/plan'
import { clp, fecha } from './format'

/**
 * LO QUE LE COBRAMOS AL NEGOCIO, EN PALABRAS (PRD del onboarding, O3-RF11).
 *
 * La pestaña Plan decía la tarjeta y el próximo cobro, y nada de los anteriores.
 * El que paga todos los meses necesita poder mirar qué le cobramos y cuándo,
 * sobre todo mientras el documento de cada cobro se emite a mano: es lo que
 * revisa antes de escribirnos por uno que no reconoce.
 *
 * Acá vive lo que se muestra de cada cobro, sin pantalla, para que cada caso
 * quede en un test. De la tarjeta no sale nada: el número no lo tenemos y los
 * últimos cuatro los dice la suscripción, arriba en la misma sección.
 */

/** Un cobro como se lee en la lista: tres columnas y nada más. */
export interface LineaDeCobro {
  /** `12-09-2026` */
  fecha: string
  /** `Plan HiGestio` o `Adicionales` */
  plan: string
  /** `$39.990` */
  monto: string
  /** `Con tu tarjeta`, `Transferencia`, `Efectivo` */
  medio: string
}

/**
 * Con qué se pagó, dicho al dueño. Las dos pasarelas son "tu tarjeta": que una
 * sea la simulada de desarrollo es cosa nuestra, no algo que él tenga que leer.
 */
const COMO_SE_PAGO: Record<MedioDelCobro, string> = {
  flow: 'Con tu tarjeta',
  simulada: 'Con tu tarjeta',
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
  otro: 'Otro medio',
}

export function comoSePago(medio: string): string {
  return (COMO_SE_PAGO as Record<string, string>)[medio] ?? 'Otro medio'
}

export function lineaDeCobro(pago: PagoDelPlan): LineaDeCobro {
  return {
    fecha: fecha(pago.fecha),
    plan: pago.concepto === 'Adicionales' ? 'Adicionales' : `Plan ${nombreDelPlan(pago.plan)}`,
    monto: clp(pago.monto),
    medio: comoSePago(pago.medio),
  }
}

/**
 * LOS COBROS QUE SE MUESTRAN. Del más nuevo al más viejo, como los manda el
 * backend, y con un tope: la pestaña es para mirar el último mes, no para
 * auditar cinco años. El resto se pide por correo mientras no haya descarga.
 */
export const COBROS_QUE_SE_MUESTRAN = 12

export function lineasDeCobros(pagos: PagoDelPlan[] | null | undefined): LineaDeCobro[] {
  if (!pagos) return []
  return pagos.slice(0, COBROS_QUE_SE_MUESTRAN).map(lineaDeCobro)
}

/**
 * ¿SE MUESTRA LA PARTE DE LOS COBROS? Solo al administrador, que es el que
 * paga, y solo si hay alguno: al negocio que está probando no se le muestra una
 * lista vacía de cobros que nunca tuvo.
 */
export function parteDeCobrosVisible(pagos: PagoDelPlan[] | null | undefined, esAdmin: boolean): boolean {
  return esAdmin && (pagos?.length ?? 0) > 0
}

/** Cuántos cobros quedaron fuera del tope, para decirlo en una línea. */
export function cobrosQueNoSeMuestran(pagos: PagoDelPlan[] | null | undefined): number {
  return Math.max(0, (pagos?.length ?? 0) - COBROS_QUE_SE_MUESTRAN)
}
