import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { LocalesPort } from '../../application/ports/locales.port';
import { StockYaAbiertoException } from '../../inventario.exceptions';

/** Forma real publicada por `catalogo` — ver `producto-creado.event.ts` (Money serializa como `{ pesos }`). */
interface ProductoCreadoEvent extends DomainEvent {
  nombre: string;
  codigo: string | null;
  precio: { pesos: number };
  /** `true` cuando lo arma la cocina: no lleva existencias propias. */
  sePrepara?: boolean;
  /** Lo que había en el local donde se creó (la carga inicial desde Excel). */
  stockInicial?: number | null;
}

/**
 * Al crearse un producto en `catalogo`, inventario le abre su ficha de stock
 * en 0 (spec.md "Eventos escuchados"). Usa `aggregateId` del
 * evento como `productoId` porque `ProductoCreado.aggregateId` ES el id del
 * agregado `Producto` (ver `producto-creado.event.ts`).
 */
@Injectable()
export class OnProductoCreadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnProductoCreadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly abrirStock: AbrirStockProductoUseCase,
    private readonly locales: LocalesPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.creado', (evento) => this.manejar(evento as ProductoCreadoEvent));
  }

  /**
   * Idempotente ante reentrega (ver docstring de `DomainEventBus`): si el
   * stock ya fue abierto por una entrega anterior del MISMO evento (camino
   * rápido + outbox, o reintento del outbox), `AbrirStockProductoUseCase` lanza
   * `StockYaAbiertoException` — se registra y se ignora, sin propagar.
   */
  private async manejar(evento: ProductoCreadoEvent): Promise<void> {
    // Un plato NO tiene existencias propias: lo que baja son sus insumos, por
    // la receta, cuando sale de la cocina. Abrirle ficha dejaría un renglón que
    // nunca se mueve y que la pantalla de Stock pediría reponer.
    if (evento.sePrepara === true) {
      this.logger.debug(
        `Producto ${evento.aggregateId} lo arma la cocina: no se le abre ficha de stock.`,
      );
      return;
    }
    // Una ficha POR LOCAL: el catálogo es del negocio, las existencias son de
    // cada local. Sin esto, cargar un producto lo dejaría vendible solo donde se
    // creó y el resto de los locales fallarían con "no existe stock".
    //
    // Cada local abre en su propio scope, y no en el de la request, porque este
    // manejador también corre desde el poller del outbox, que no tiene local.
    //
    // EL STOCK INICIAL VA SOLO AL LOCAL DONDE SE CREÓ el producto (O7-RF4): es
    // lo que hay ahí, no en los otros, que nacen en 0 como siempre. Ese local es
    // el de la request en el camino rápido, y el que el buzón anotó con el evento
    // cuando lo reentrega. Si la ficha ya estaba, no se pisa: `StockYaAbierto`.
    const localDeOrigen = SucursalContext.filtro();
    for (const localId of await this.locales.listarAbiertos()) {
      const cantidadInicial =
        localId === localDeOrigen && evento.stockInicial != null ? evento.stockInicial : undefined;
      try {
        await SucursalContext.runEn(localId, () =>
          this.abrirStock.execute({
            productoId: evento.aggregateId,
            ...(cantidadInicial !== undefined ? { cantidadInicial } : {}),
          }),
        );
      } catch (error) {
        if (error instanceof StockYaAbiertoException) {
          this.logger.debug(
            `Stock ya abierto para producto ${evento.aggregateId} en el local ${localId}; ` +
              'se ignora la reentrega del evento.',
          );
          continue;
        }
        throw error;
      }
    }
  }
}
