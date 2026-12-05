

/** Lo mínimo para que alguien reconozca su negocio en una lista y lo elija. */
export interface NegocioConocido {
  tenantId: string;
  /** Lo que va en la dirección: `elsol` de `elsol.higestio.com`. */
  subdominio: string;
  /** El nombre de verdad, que es lo que la persona reconoce. */
  nombre: string;
}

/**
 * Cómo se llaman los negocios, visto desde identidad.
 *
 * Es un puerto por lo mismo que `PlanDelNegocioPort`: identidad no depende de
 * tenancy, depende de un contrato. Lo necesita solo para una cosa, y bien
 * acotada: cuando un correo trabaja en más de un negocio, hay que mostrárselos
 * para que elija, y "elegir" con ids sueltos no lo hace nadie.
 */
export abstract class DirectorioDeNegociosPort {
  /**
   * Los negocios de esos ids. Los que no existan se omiten en vez de fallar:
   * un id colgado es un problema nuestro, y no es razón para dejar a alguien
   * sin poder entrar a los otros que sí están bien.
   */
  abstract buscarPorIds(tenantIds: string[]): Promise<NegocioConocido[]>;
}
