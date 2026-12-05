import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';
import { MovimientoStockRepository } from '../../domain/repositories/movimiento-stock.repository';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

interface ItemRemitoDespachadoDTO {
  /** Null = renglón libre: no hay stock que reponer. */
  productoId: string | null;
  cantidad: number;
}

/** Forma real publicada por `despacho` — ver `remito-anulado.event.ts`. */
interface RemitoAnuladoEvent extends DomainEvent {
  numero: number;
  items: ItemRemitoDespachadoDTO[];
}

/**
 * Al anularse un remito emitido, inventario repone el stock de cada ítem que
 * referencia un producto de catálogo (motivo `anulacion_remito`) — la reversa
 * exacta de `remito.emitido` (ver `on-remito-emitido.handler.ts`). Completa
 * la promesa que ya documentaba `AnularRemitoUseCase`/`Remito.anular` pero
 * que hasta ahora nadie cumplía.
 *
 * Idempotente por `referenciaId` = `anulacion_remito:{aggregateId}:{índice de
 * ítem}`: usa un prefijo distinto al de `remito.emitido` a propósito, para
 * que la entrada de la anulación y la salida de la emisión original nunca
 * colisionen en `MovimientoStockRepository.existeConReferencia` aunque
 * compartan `aggregateId` (el id del remito) e índice. Una reentrega del
 * MISMO `remito.anulado` (camino rápido + outbox, ver `DomainEventBus`) no
 * repone el stock dos veces.
 *
 * REPONE LO QUE BAJÓ, NO LO QUE DICE EL PAPEL. Cuánto devolver lo dice el
 * kardex: el movimiento `remito:{id}:{índice}` que dejó la emisión. La línea
 * que nunca descontó (sin ficha de stock cuando se emitió, o una guía vieja de
 * cuando la línea sin stock suficiente se saltaba) no repone nada: antes
 * reponía la cantidad completa y dejaba mercadería que nunca había salido.
 * Y repone en el local de donde salió, que es el que dice el kardex.
 */
@Injectable()
export class OnRemitoAnuladoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnRemitoAnuladoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrarEntrada: RegistrarEntradaStockUseCase,
    private readonly movimientos: MovimientoStockRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('remito.anulado', (evento) => this.manejar(evento as RemitoAnuladoEvent));
  }

  private async manejar(evento: RemitoAnuladoEvent): Promise<void> {
    const salidas = await this.movimientos.listarPorReferencias(
      evento.items.map((_, indice) => `remito:${evento.aggregateId}:${indice}`),
    );
    const porReferencia = new Map(salidas.map((m) => [m.referenciaId, m]));

    for (const [indice, item] of evento.items.entries()) {
      if (!item.productoId) {
        continue; // renglón libre, sin vínculo a catálogo.
      }
      const salida = porReferencia.get(`remito:${evento.aggregateId}:${indice}`);
      if (salida === undefined) continue; // nunca bajó: nada que devolver.
      const reponer = () =>
        this.registrarEntrada.execute({
          productoId: salida.productoId.toString(),
          cantidad: salida.cantidad,
          motivo: 'anulacion_remito',
          referenciaId: `anulacion_remito:${evento.aggregateId}:${indice}`,
        });
      try {
        const local = await this.movimientos.localDeLaReferencia(`remito:${evento.aggregateId}:${indice}`);
        await (local === null ? reponer() : SucursalContext.runEn(local, reponer));
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          this.logger.warn(
            `Anulación de remito ${evento.aggregateId}: producto ${item.productoId} sin stock abierto, se ignora la línea.`,
          );
          continue;
        }
        this.logger.error(
          `Falló la reposición de stock por anulación de remito (remito ${evento.aggregateId})`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }
}
