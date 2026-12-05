import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';

interface ItemRemitoDespachadoDTO {
  /** Null = renglón libre: no hay stock que mover. */
  productoId: string | null;
  cantidad: number;
}

/** Forma real publicada por `despacho` — ver `remito-emitido.event.ts`. */
interface RemitoEmitidoEvent extends DomainEvent {
  clienteId: string;
  numero: number;
  items: ItemRemitoDespachadoDTO[];
}

/**
 * Al emitirse un remito, inventario descuenta el stock de cada ítem que
 * referencia un producto de catálogo (motivo `remito`) — la promesa que ya
 * documentaban `EmitirRemitoUseCase`/`Remito.emitir` pero que hasta ahora
 * nadie cumplía: no había ningún suscriptor de `remito.emitido` en este
 * módulo.
 *
 * Idempotente por `referenciaId` = `remito:{aggregateId}:{índice de ítem}`:
 * `RegistrarSalidaStockUseCase` consulta el kardex
 * (`MovimientoStockRepository.existeConReferencia`) antes de aplicar, así que
 * una reentrega del MISMO `remito.emitido` (camino rápido + outbox, ver
 * `DomainEventBus`) no descuenta el stock dos veces.
 *
 * STOCK INSUFICIENTE: DESCUENTA IGUAL, AUNQUE QUEDE NEGATIVO (RN-02).
 *
 * Antes la línea sin stock suficiente se saltaba ENTERA: la guía salía con 10
 * cajas, el sistema tenía 8, y el stock seguía diciendo 8 aunque el camión ya
 * se las había llevado. La guía ya está emitida (otro módulo) y la mercadería
 * ya salió: el kardex tiene que decir lo mismo. El negativo es la señal honesta
 * de que había menos anotado que lo que se despachó, igual que en la venta.
 */
@Injectable()
export class OnRemitoEmitidoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnRemitoEmitidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrarSalida: RegistrarSalidaStockUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('remito.emitido', (evento) => this.manejar(evento as RemitoEmitidoEvent));
  }

  private async manejar(evento: RemitoEmitidoEvent): Promise<void> {
    for (const [indice, item] of evento.items.entries()) {
      if (!item.productoId) {
        continue; // renglón libre, sin vínculo a catálogo.
      }
      try {
        await this.registrarSalida.execute({
          productoId: item.productoId,
          cantidad: item.cantidad,
          motivo: 'remito',
          referenciaId: `remito:${evento.aggregateId}:${indice}`,
          permitirNegativo: true,
        });
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          this.logger.warn(
            `Remito ${evento.aggregateId}: producto ${item.productoId} sin stock abierto, se ignora la línea.`,
          );
          continue;
        }
        this.logger.error(
          `Falló el descuento de stock por remito (remito ${evento.aggregateId})`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }
}
