/**
 * LO QUE QUEDA EN LAS REPISAS DE UN LOCAL (19-10-2026). Lo pregunta el cierre
 * de un local: cerrarlo con mercadería adentro la deja fuera de todo (no se
 * vende, no se cuenta y deja de verse en Stock), y el dueño no se entera.
 *
 * Es un puerto porque tenancy no conoce el inventario: lo cumple un adapter.
 */
export interface StockDelLocal {
  /** Cuántos productos tienen saldo mayor que cero. */
  productos: number;
  /** Cuánta plata hay ahí al costo; `null` si ninguno tiene costo. */
  alCosto: number | null;
}

export abstract class StockDelLocalPort {
  abstract queQueda(sucursalId: string): Promise<StockDelLocal>;
}
