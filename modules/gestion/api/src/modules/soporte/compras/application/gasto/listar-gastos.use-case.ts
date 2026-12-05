import { GastoRepository, PeriodoDeGastos } from '../../domain/repositories/gasto.repository';

export interface GastoItem {
  id: string;
  categoriaId: string;
  descripcion: string;
  monto: number;
  fecha: Date;
  estado: string;
  medioPago: string;
  /** El local del gasto, o `null` si es General del negocio. */
  sucursalId: string | null;
  /** El IVA de su factura, o `null` si no trae factura (24-10-2026). */
  ivaFactura: number | null;
}

/**
 * Los gastos que se ven desde donde está la sesión (el tablero de gastos: el
 * front agrupa y filtra). Parado en un local, los suyos y los generales del
 * negocio; en "Todos los locales", todos.
 */
export class ListarGastosUseCase {
  constructor(private readonly gastos: GastoRepository) {}

  /**
   * Con período, solo los gastos de esos días: la pantalla pedía todo el
   * historial para mostrar un mes, y un negocio con años de gastos lo bajaba
   * entero cada vez.
   */
  async execute(periodo: PeriodoDeGastos = {}): Promise<GastoItem[]> {
    const gastos = await this.gastos.listarTodos(periodo);
    return gastos.map((g) => ({
      id: g.id.toString(),
      categoriaId: g.categoriaId.toString(),
      descripcion: g.descripcion,
      monto: g.monto.pesos,
      fecha: g.fecha,
      estado: g.estado.codigo,
      medioPago: g.medioPago.codigo,
      sucursalId: g.sucursalId,
      ivaFactura: g.ivaDeLaFactura?.pesos ?? null,
    }));
  }
}
