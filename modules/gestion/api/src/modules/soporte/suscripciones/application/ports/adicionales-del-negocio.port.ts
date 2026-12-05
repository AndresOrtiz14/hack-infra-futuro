export interface CantidadesDeAdicionales {
  sucursales: number;
  usuarios: number;
  packs: number;
}

export const SIN_ADICIONALES: CantidadesDeAdicionales = Object.freeze({ sucursales: 0, usuarios: 0, packs: 0 });

export interface EstadoDeAdicionales {
  /** Lo que el negocio tiene contratado a la fecha que se preguntó. */
  vigentes: CantidadesDeAdicionales;
  /** Lo que queda cuando baje lo que sacó; `null` si no hay baja por venir. */
  proximos: CantidadesDeAdicionales | null;
  bajanEl: Date | null;
  enPrueba: boolean;
}

/**
 * LOS ADICIONALES DEL NEGOCIO, vistos desde el cobro.
 *
 * Qué tiene contratado y cómo cambia es de `tenancy`; este módulo solo decide
 * cuándo se cobra. El cruce va por un adaptador de infraestructura.
 */
export abstract class AdicionalesDelNegocioPort {
  /** `null` si el negocio no existe. */
  abstract consultar(negocioId: string, ahora: Date): Promise<EstadoDeAdicionales | null>;

  /** Lanza si alguna cantidad no sirve, antes de cobrar nada. */
  abstract exigirValidos(cantidades: CantidadesDeAdicionales): void;

  /** Quedan estas cantidades desde ya, y se borra la baja que hubiera programada. */
  abstract dejar(negocioId: string, cantidades: CantidadesDeAdicionales): Promise<void>;

  /** Lo que hay sigue hasta `bajanEl`, y desde ahí queda `proximos`. */
  abstract programarBaja(
    negocioId: string,
    proximos: CantidadesDeAdicionales,
    bajanEl: Date,
    ahora: Date,
  ): Promise<void>;
}
