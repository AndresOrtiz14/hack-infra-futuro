import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RevertirCostoDeCompraAnuladaUseCase } from '../../application/producto/revertir-costo-de-compra-anulada.use-case';

/** Forma publicada por `compras` (ver `compra-anulada.event.ts`): solo importa cuántas líneas trae. */
interface CompraAnuladaEvent extends DomainEvent {
  lineas: Array<{ productoId: string; cantidad: number }>;
}

/**
 * AL ANULAR UNA COMPRA, EL COSTO VUELVE A LO DE ANTES cuando esa compra fue el
 * último cambio (ver `decidirReversionDelCosto`). Inventario, por su lado, saca
 * la mercadería (`OnCompraAnuladaHandler`): son dos efectos de la misma
 * anulación y cada módulo hace el suyo.
 *
 * Lo que no se puede revertir con certeza queda como estaba y se anota en el
 * log; la pantalla de Compras avisa que hay que revisar el costo.
 */
@Injectable()
export class OnCompraAnuladaRevertirCostoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCompraAnuladaRevertirCostoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly revertir: RevertirCostoDeCompraAnuladaUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('compra.anulada', (evento) => this.manejar(evento as CompraAnuladaEvent));
  }

  private async manejar(evento: CompraAnuladaEvent): Promise<void> {
    const resultados = await this.revertir.execute({
      compraId: evento.aggregateId,
      lineas: Array.isArray(evento.lineas) ? evento.lineas.length : 0,
    });
    for (const r of resultados) {
      if (r.estado === 'no-se-puede' && r.motivo !== 'no-cambio-el-costo') {
        this.logger.warn(
          `Compra ${evento.aggregateId} anulada: el costo del producto ${r.productoId} no se revirtió solo (${r.motivo}).`,
        );
      }
    }
  }
}
