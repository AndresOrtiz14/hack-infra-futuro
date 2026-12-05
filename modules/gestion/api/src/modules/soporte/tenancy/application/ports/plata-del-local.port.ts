/**
 * LA PLATA QUE QUEDA EN LAS CAJAS DE UN LOCAL (24-10-2026). Lo pregunta el
 * cierre de un local, como la mercadería: cerrarlo con plata en su caja la deja
 * fuera de todo cuadre (nadie abre turno ahí) y el dueño no se entera.
 *
 * Es un puerto porque tenancy no conoce tesorería: lo cumple un adapter.
 */
export interface PlataDelLocal {
  /** Lo que suman sus cajas con saldo. */
  total: number;
  /** Cada caja con plata, con su nombre: "Caja: $45.000". */
  cajas: Array<{ nombre: string; saldo: number }>;
}

export abstract class PlataDelLocalPort {
  abstract queQueda(sucursalId: string): Promise<PlataDelLocal>;
}
