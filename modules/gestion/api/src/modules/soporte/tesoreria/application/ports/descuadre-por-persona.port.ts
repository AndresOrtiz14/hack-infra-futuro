/**
 * Cómo viene cuadrando cada persona. Un descuadre suelto es un error humano
 * normal; el mismo nombre repitiendo faltantes durante un mes es otra cosa —
 * y es un dato que el dueño hoy no puede sacar sin revisar cierre por cierre.
 */
export interface DescuadreDeUnaPersona {
  /** Nombre de quien cerró. Los cierres sin usuario quedan fuera. */
  persona: string;
  /** Cuántos cierres hizo en el período. */
  cierres: number;
  /** Cuántos de esos cuadraron justo. */
  cuadraron: number;
  /** Suma de todos sus descuadres, con signo: negativo faltó, positivo sobró. */
  descuadreTotal: number;
  /** El peor faltante de un solo cierre (0 si nunca faltó). */
  peorFaltante: number;
  /**
   * C2: lo mismo pero por medio. `descuadreTotal` y `peorFaltante` de arriba
   * son SOLO EFECTIVO (el cuadre contra el cajón, como siempre); acá va la
   * tarjeta aparte: un faltante de tarjeta casi siempre es una venta digitada
   * dos veces en la máquina, no plata que falta, y mezclarlos acusaría mal.
   */
  porMedio: {
    efectivo: { descuadreTotal: number; peorFaltante: number };
    tarjeta: { cierres: number; descuadreTotal: number; peorFaltante: number };
    transferencia: { cierres: number; descuadreTotal: number; peorFaltante: number };
  };
}

export abstract class HistorialDeDescuadresPort {
  /** De los últimos `dias` días, ordenado por quién acumula más faltante. */
  abstract porPersona(dias: number): Promise<DescuadreDeUnaPersona[]>;
}
