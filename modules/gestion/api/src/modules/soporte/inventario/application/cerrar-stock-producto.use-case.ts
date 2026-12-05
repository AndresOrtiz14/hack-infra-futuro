import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { StockRepository } from '../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../domain/repositories/movimiento-stock.repository';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';

export interface CerrarStockProductoInput {
  productoId: string;
  /** De dónde viene el cierre. Va en el movimiento para poder rastrearlo después. */
  referenciaId?: string | null;
}

/**
 * Cierra la ficha de stock de un producto que pasó a armarse en la cocina.
 *
 * EL SALDO NO DESAPARECE EN SILENCIO. Si la ficha tenía existencias, primero se
 * ajusta a cero con su movimiento y recién después se saca. Un saldo que se
 * evapora sin dejar rastro es exactamente lo que hace que el dueño deje de
 * creerle al kardex, y este arreglo existe para lo contrario.
 *
 * EL MOTIVO ES `ajuste_manual` y no uno nuevo: lo que pasó es que la ficha
 * decía mal. Nunca hubo "seis lomos en el depósito" — lo que había eran los
 * insumos. No es merma (no se perdió nada) ni producción (no se fabricó nada);
 * es el sistema corrigiendo un número que nunca fue cierto, que es justo lo que
 * significa un ajuste.
 *
 * Es idempotente: sin ficha no hace nada. El bus reentrega el mismo evento por
 * diseño (camino rápido más outbox).
 */
export class CerrarStockProductoUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly movimientos: MovimientoStockRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CerrarStockProductoInput): Promise<void> {
    // El ajuste a cero se decide ADENTRO del candado de la ficha, sobre el
    // saldo recién leído: calcularlo antes, sobre una lectura sin lock, dejaba
    // que la venta que caía en el medio quedara sin explicación en el kardex —
    // el movimiento de cierre decía "se ajustaron seis" cuando quedaban tres,
    // y es el único rastro que sobrevive, porque la ficha después se borra.
    const stock = await this.stocks.cerrarFichaAtomico(
      UniqueEntityId.desde(input.productoId),
      (ficha) => {
        if (ficha.cantidad !== 0) {
          // `ajustar` y no `registrarSalida` porque el saldo puede venir
          // NEGATIVO: es el estado normal de un plato al que se le estuvo
          // descontando stock que no tenía, y es la mitad de lo que este
          // arreglo viene a limpiar.
          ficha.ajustar(0, MotivoMovimiento.AJUSTE_MANUAL, input.referenciaId ?? null);
        }
      },
    );
    if (stock === null) return;
    await this.publisher.publish(stock.pullDomainEvents());
  }
}
