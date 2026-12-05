import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { CerrarStockProductoUseCase } from '../../application/cerrar-stock-producto.use-case';
import { LocalesPort } from '../../application/ports/locales.port';
import { StockYaAbiertoException } from '../../inventario.exceptions';

/** Forma real publicada por `catalogo` — ver `como-se-repone-cambiado.event.ts`. */
interface ComoSeReponeCambiadoEvent extends DomainEvent {
  sePrepara: boolean;
}

/**
 * Cambió cómo se repone un producto: la ficha de stock lo sigue.
 *
 *   Un producto O lleva su propio stock, O se explota por receta.
 *   Nunca las dos, nunca ninguna.
 *
 * Hasta que existió este manejador, la ficha se decidía una sola vez al crear
 * el producto y después nadie la volvía a mirar. Las dos mitades del agujero:
 *
 * - Marcar "lo arma la cocina" a algo que ya tenía ficha lo dejaba con las dos
 *   cosas, y al cobrarlo se descontaba dos veces: los insumos por la receta y
 *   las unidades por su propia ficha.
 * - Desmarcarlo dejaba sin ficha a algo que ahora se compra hecho, así que no
 *   había dónde cargarle la mercadería que llega.
 *
 * POR QUÉ UNA FICHA POR LOCAL: el catálogo es del negocio y las existencias son
 * de cada local. Mismo criterio que `OnProductoCreadoHandler`, y por el mismo
 * motivo se abre el scope de cada local a mano: este manejador también corre
 * desde el poller del outbox, que no tiene local activo.
 */
@Injectable()
export class OnComoSeReponeCambiadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnComoSeReponeCambiadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly abrirStock: AbrirStockProductoUseCase,
    private readonly cerrarStock: CerrarStockProductoUseCase,
    private readonly locales: LocalesPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.como-se-repone-cambio', (evento) =>
      this.manejar(evento as ComoSeReponeCambiadoEvent),
    );
  }

  private async manejar(evento: ComoSeReponeCambiadoEvent): Promise<void> {
    for (const localId of await this.locales.listarAbiertos()) {
      await SucursalContext.runEn(localId, async () => {
        if (evento.sePrepara) {
          // SIN REFERENCIA a propósito. La idempotencia acá no la da la
          // referencia sino la ficha: cerrada una vez, la reentrega del evento
          // no encuentra nada que cerrar. Y una referencia armada con el id del
          // producto chocaría contra el índice único del kardex apenas hubiera
          // dos locales, o apenas alguien marcara y desmarcara dos veces: el
          // cierre fallaría entero por querer ser prolijo.
          await this.cerrarStock.execute({ productoId: evento.aggregateId });
          return;
        }
        try {
          await this.abrirStock.execute({ productoId: evento.aggregateId });
        } catch (error) {
          if (error instanceof StockYaAbiertoException) {
            this.logger.debug(
              `Stock ya abierto para producto ${evento.aggregateId} en el local ${localId}; se ignora la reentrega.`,
            );
            return;
          }
          throw error;
        }
      });
    }
  }
}
