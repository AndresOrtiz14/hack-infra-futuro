import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ActualizarStockMinimoUseCase } from '../../application/actualizar-stock-minimo.use-case';
import { LocalesPort } from '../../application/ports/locales.port';
import { StockNoEncontradoException } from '../../inventario.exceptions';

/** Forma real publicada por `catalogo` — ver `stock-minimo-cambiado.event.ts`. */
interface StockMinimoCambiadoEvent extends DomainEvent {
  stockMinimo: number;
}

/**
 * EL MÍNIMO DE LA FICHA DEL PRODUCTO LLEGA A STOCK.
 *
 * "Avisar cuando queden 12" se escribe en la ficha del producto (Productos, o
 * la columna del Excel), pero Stock y "Para reponer" leen el de la ficha de
 * stock de cada local. Nadie los unía: el de la ficha del producto se guardaba
 * y Stock seguía en 0, así que nunca avisaba.
 *
 * Se copia a TODOS los locales: el producto es del negocio. Si en un local se
 * quiere otro número, se cambia en Stock después, y queda hasta que alguien
 * vuelva a cambiar el de la ficha del producto.
 *
 * Idempotente por naturaleza: fijar el mismo número dos veces deja lo mismo.
 * El local sin ficha (el producto lo arma la cocina) se saltea.
 */
@Injectable()
export class OnStockMinimoCambiadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnStockMinimoCambiadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly actualizarMinimo: ActualizarStockMinimoUseCase,
    private readonly locales: LocalesPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.stock-minimo-cambio', (evento) =>
      this.manejar(evento as StockMinimoCambiadoEvent),
    );
  }

  private async manejar(evento: StockMinimoCambiadoEvent): Promise<void> {
    for (const localId of await this.locales.listarAbiertos()) {
      try {
        await SucursalContext.runEn(localId, () =>
          this.actualizarMinimo.execute({
            productoId: evento.aggregateId,
            stockMinimo: evento.stockMinimo,
          }),
        );
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          this.logger.debug(
            `Producto ${evento.aggregateId} sin ficha de stock en el local ${localId}; no hay mínimo que fijar.`,
          );
          continue;
        }
        throw error;
      }
    }
  }
}
