

/** Lo que identidad necesita saber del plan contratado para dar de alta gente. */
export interface TopeDeUsuarios {
  /** `Infinity` es "sin tope", no un número grande. */
  tope: number;
  /** Ya no hay tope por local (08-11-2026): siempre `Infinity`. */
  porLocal: number;
  /** El plan contratado, para el mensaje: "tu plan incluye 2 personas". */
  plan: string;
}

/**
 * El tope de personas del plan, visto desde identidad.
 *
 * Es un puerto y no una llamada directa a tenancy por la razón de siempre:
 * identidad no depende de tenancy, depende de un contrato. Y porque el tope es
 * política COMERCIAL: el día que marketing mueva el número, identidad no se
 * entera.
 */
export abstract class PlanDelNegocioPort {
  abstract topeDeUsuarios(): Promise<TopeDeUsuarios>;
}
