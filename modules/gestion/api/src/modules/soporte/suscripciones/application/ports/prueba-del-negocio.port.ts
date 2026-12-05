/**
 * LA PRUEBA DEL NEGOCIO, estirada hasta el primer cobro del plan anual.
 *
 * El que elige pagar por año parte con un mes gratis: la pasarela cobra recién
 * ese día, y hasta entonces el negocio tiene que poder vender. Cómo se estira
 * la prueba (a quién sí, y que no suma días) es de `tenancy`; este módulo solo
 * pide que llegue hasta esa fecha.
 *
 * Quien lo implementa: deja la prueba al menos hasta `hasta` si el negocio
 * nunca activó un plan, y no hace nada si ya pagó. Repetirlo con la misma fecha
 * no cambia nada.
 */
export abstract class PruebaDelNegocioPort {
  abstract cubrirHasta(negocioId: string, hasta: Date): Promise<void>;
}
