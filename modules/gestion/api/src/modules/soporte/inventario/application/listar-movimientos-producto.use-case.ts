import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStockRepository } from '../domain/repositories/movimiento-stock.repository';

export interface ListarMovimientosProductoInput {
  productoId: string;
  /** Desde qué lugar, del más reciente (0) hacia atrás. */
  desde?: number;
  /** Cuántos: `MOVIMIENTOS_POR_PAGINA` si no se dice, nunca más de `MOVIMIENTOS_MAXIMO`. */
  cuantos?: number;
}

/**
 * EL HISTORIAL DE UN PRODUCTO TIENE TOPE (revisión del 28-11-2026, #118). Se
 * devolvía entero: un producto que se vende todo el día junta miles de
 * movimientos en un año, y la ventana de Historial los pedía todos de una.
 * Ahora va de a tramos, del más reciente hacia atrás; la pantalla pide el
 * siguiente con `desde`.
 */
export const MOVIMIENTOS_POR_PAGINA = 100;
export const MOVIMIENTOS_MAXIMO = 500;

export interface MovimientoStockDTO {
  id: string;
  tipo: string;
  motivo: string;
  cantidad: number;
  cantidadResultante: number;
  occurredOn: Date;
  /** Id del documento origen (compra/venta/remito) que generó el movimiento; null si fue manual. */
  referenciaId: string | null;
}

/** Historial (ledger) de movimientos de un producto, para trazabilidad. */
export class ListarMovimientosProductoUseCase {
  constructor(private readonly movimientos: MovimientoStockRepository) {}

  async execute(input: ListarMovimientosProductoInput): Promise<MovimientoStockDTO[]> {
    const entero = (n: number | undefined, porDefecto: number) =>
      n === undefined || !Number.isFinite(n) ? porDefecto : Math.trunc(n);
    const desde = Math.max(entero(input.desde, 0), 0);
    const cuantos = Math.min(Math.max(entero(input.cuantos, MOVIMIENTOS_POR_PAGINA), 1), MOVIMIENTOS_MAXIMO);
    const movimientos = await this.movimientos.listarPorProducto(UniqueEntityId.desde(input.productoId), {
      desde,
      cuantos,
    });
    return movimientos.map((m) => ({
      id: m.id.toString(),
      tipo: m.tipo.codigo,
      motivo: m.motivo.codigo,
      cantidad: m.cantidad,
      cantidadResultante: m.cantidadResultante,
      occurredOn: m.occurredOn,
      referenciaId: m.referenciaId,
    }));
  }
}
