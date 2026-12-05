import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';
import { StockRepository } from '../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../domain/repositories/movimiento-stock.repository';
import { AjusteSinCambioException, StockNoEncontradoException } from '../inventario.exceptions';
import {
  MedidaDeLaDiferencia,
  UMBRAL_DE_DIFERENCIA_POR_DEFECTO,
  UmbralDeDiferencia,
  medirLaDiferencia,
} from '../domain/diferencia-grande';
import { DiferenciaGrandeEnElStock } from '../domain/events/diferencia-grande.event';
import { ProductosDelTraspasoPort } from './ports/productos-del-traspaso.port';

export interface AjustarStockInput {
  productoId: string;
  /** Cantidad física contada (el ledger registra el delta). */
  cantidadNueva: number;
  motivo?: string;
  /**
   * Identidad del conteo, OPCIONAL: la manda la pantalla (clave de
   * idempotencia) para que el doble toque con wifi malo no aplique el ajuste
   * dos veces. Sin ella funciona como siempre: nunca idempotente.
   */
  referenciaId?: string;
  /** El local donde se ajustó, para el aviso al dueño. */
  sucursalId?: string | null;
}

/**
 * "Se ajustó", "ese mismo conteo ya estaba aplicado" (la clave llegó dos veces)
 * o "lo contado es lo que el sistema tenía": nada que corregir, y no es un error.
 */
export type ResultadoAjusteStock = 'registrado' | 'ya-estaba' | 'sin-cambio';

/** El ajuste con su diferencia: cuánto cambió y cuánta plata es a costo. */
export interface AjusteConDiferencia {
  resultado: ResultadoAjusteStock;
  /** Lo nuevo menos lo que había; `null` si no se movió nada. */
  diferencia: number | null;
  /** Ver `diferencia-grande.ts`. `null` si no se movió nada o no se pudo valorizar. */
  medida: MedidaDeLaDiferencia | null;
}

/** Ajusta el stock a la cantidad contada (inventario físico). */
export class AjustarStockUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly movimientos: MovimientoStockRepository,
    private readonly publisher: EventPublisher,
    /** El nombre y el costo del producto, para valorizar la diferencia. Opcional para los tests de antes. */
    private readonly productos?: ProductosDelTraspasoPort,
    private readonly umbral: () => UmbralDeDiferencia = () => UMBRAL_DE_DIFERENCIA_POR_DEFECTO,
  ) {}

  async execute(input: AjustarStockInput): Promise<ResultadoAjusteStock> {
    return (await this.ajustarConDiferencia(input)).resultado;
  }

  /**
   * El ajuste, y cuánto movió. Si la diferencia es grande (re-auditoría del
   * 19-10) se le avisa al dueño: fijar el stock a mano es la forma más corta
   * de hacer desaparecer mercadería.
   */
  async ajustarConDiferencia(input: AjustarStockInput): Promise<AjusteConDiferencia> {
    let saldoAntes: number | null = null;
    const motivo = input.motivo ? MotivoMovimiento.desdeCodigo(input.motivo) : MotivoMovimiento.AJUSTE_MANUAL;
    // El ajuste FIJA la cantidad contada, así que es el más sensible de los
    // tres: leer afuera del lock significa fijar un total calculado sobre un
    // stock que ya cambió, y el conteo físico queda mal.
    let resultado;
    try {
      resultado = await this.stocks.aplicarMovimientoAtomico(
        UniqueEntityId.desde(input.productoId),
        // La referencia es la clave que genera la pantalla (si la manda): el
        // índice único parcial por (negocio, referencia) hace el resto.
        input.referenciaId ?? null,
        (stock) => {
          saldoAntes = stock.cantidad;
          return stock.ajustar(input.cantidadNueva, motivo, input.referenciaId ?? null); // lanza si no hay cambio
        },
      );
    } catch (error) {
      // CONTAR Y QUE CALCE NO ES UN ERROR. El dominio se niega a anotar un
      // movimiento de cero (no deja renglones fantasma en el historial), pero a
      // la persona que contó hay que decirle que está bien, no pintarle un rojo.
      if (error instanceof AjusteSinCambioException) return { resultado: 'sin-cambio', diferencia: null, medida: null };
      throw error;
    }

    if (resultado.estado === 'stock-no-encontrado') {
      throw new StockNoEncontradoException(input.productoId);
    }
    if (resultado.estado === 'ya-aplicado') {
      return { resultado: 'ya-estaba', diferencia: null, medida: null };
    }
    await this.publisher.publish(resultado.stock.pullDomainEvents());
    const antes: number = saldoAntes ?? resultado.stock.cantidad;
    const diferencia = Math.round((input.cantidadNueva - antes) * 1000) / 1000;
    const medida = await this.medir(input, diferencia, antes);
    return { resultado: 'registrado', diferencia, medida };
  }

  private async medir(input: AjustarStockInput, diferencia: number, saldoAntes: number): Promise<MedidaDeLaDiferencia | null> {
    if (this.productos === undefined) return null;
    const datos = (await this.productos.datos([input.productoId])).get(input.productoId);
    const medida = medirLaDiferencia(
      [{ productoId: input.productoId, descripcion: datos?.nombre ?? 'Producto', diferencia, saldoAntes, costo: datos?.costo ?? null }],
      this.umbral(),
    );
    if (medida.grande) {
      await this.publisher.publish([
        new DiferenciaGrandeEnElStock(
          // Uno por ajuste: con la clave de la pantalla, el reintento no avisa dos veces.
          `ajuste:${input.productoId}:${input.referenciaId ?? new Date().toISOString()}`,
          'ajuste',
          medida.plata,
          medida.plataMovida,
          medida.porcentaje,
          medida.productos,
          medida.productos.length,
          input.sucursalId ?? null,
        ),
      ]);
    }
    return medida;
  }
}
