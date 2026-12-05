/**
 * A qué ritmo se gastan los folios: cuántos se usaron desde un momento, por tipo
 * de documento, en el negocio y el ambiente activos.
 */
export abstract class ConsumoDeFoliosPort {
  /** `tipoDte → folios usados desde `desde``. Un tipo sin uso no aparece. */
  abstract foliosUsadosDesde(desde: Date): Promise<Map<number, number>>;
}
