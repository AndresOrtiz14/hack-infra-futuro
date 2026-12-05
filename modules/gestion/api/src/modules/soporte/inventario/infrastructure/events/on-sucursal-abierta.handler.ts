import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { StockRepository } from '../../domain/repositories/stock.repository';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { ProductoSinFichaDeStockException, StockYaAbiertoException } from '../../inventario.exceptions';

/**
 * Al abrirse (o reabrirse) un local, le abre la ficha en 0 a todo lo que el
 * negocio ya vende y todavía no la tiene ahí.
 *
 * POR QUÉ: sin esto el local nuevo nace sin fichas, y el dueño que entra a
 * cargarle mercadería se topa con "no existe stock" producto por producto. La
 * lista de productos sale de las fichas que ya existen en otros locales, que es
 * exactamente el catálogo que el negocio maneja — así inventario no necesita
 * depender del módulo de catálogo para esto.
 *
 * Es idempotente ante reentrega igual que `OnProductoCreadoHandler`: si la
 * ficha ya estaba, se ignora.
 */
@Injectable()
export class OnSucursalAbiertaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnSucursalAbiertaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly abrirStock: AbrirStockProductoUseCase,
    private readonly stocks: StockRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('sucursal.abierta', (evento) => this.manejar(evento));
    // AL REABRIR UN LOCAL, LO MISMO (24-10-2026): el producto que se creó
    // mientras estuvo cerrado abrió su ficha solo en los locales abiertos, y
    // sin esto el local reabierto lo vendía sin descontarlo. Lo que ya tenía
    // ficha se salta (`StockYaAbierto`), así que su stock no se toca.
    this.bus.subscribe('sucursal.reabierta', (evento) => this.manejar(evento));
  }

  private async manejar(evento: DomainEvent): Promise<void> {
    const localId = evento.aggregateId;
    const productos = await this.stocks.listarProductosConFicha();
    let abiertas = 0;
    for (const productoId of productos) {
      try {
        await SucursalContext.runEn(localId, () =>
          this.abrirStock.execute({ productoId: productoId.toString() }),
        );
        abiertas += 1;
      } catch (error) {
        if (error instanceof StockYaAbiertoException || error instanceof ProductoSinFichaDeStockException) {
          continue;
        }
        throw error;
      }
    }
    this.logger.log(`Local ${localId}: se abrieron ${abiertas} fichas de stock en 0.`);
  }
}
