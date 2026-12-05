export interface DatosDelNegocioParaCobrar {
  nombre: string;
  /** Lo que va en la dirección: `elsol` de `elsol.higestio.com`. A esa se vuelve después de pagar. */
  subdominio: string;
  /** Donde la pasarela manda los comprobantes. `null` si el negocio no tiene ninguno. */
  correo: string | null;
  /**
   * El plan que tiene hoy y hasta cuándo lo tiene pagado. `null` si no tiene
   * nada pagado (en prueba, o nunca pagó). Con esto, volver a contratar el
   * mismo plan no cobra dos veces los mismos días.
   */
  pagado: { plan: string; hasta: Date } | null;
  /**
   * Si NUNCA ACTIVÓ UN PLAN (está probando, o se le venció la prueba sin
   * pagar), hasta cuándo va o fue su prueba. `null` si ya pagó alguna vez o
   * está activo de otra forma. Es lo que decide si al anual le toca el mes gratis.
   */
  prueba: { hasta: Date | null } | null;
}

/**
 * Lo que el cobro necesita saber del negocio, sin depender de `tenancy` ni de
 * `identidad`: un contrato, cumplido por un adaptador de infraestructura.
 */
export abstract class DatosDelNegocioPort {
  abstract buscar(negocioId: string): Promise<DatosDelNegocioParaCobrar | null>;
}
