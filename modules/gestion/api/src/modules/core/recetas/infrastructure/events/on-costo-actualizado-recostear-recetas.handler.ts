import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RecostearRecetasQueUsanUseCase } from '../../application/recostear-recetas-que-usan.use-case';

/** Forma real de `producto.costo-actualizado` (ver `catalogo/domain/events`). */
interface CostoActualizadoDTO extends DomainEvent {
  origen: string;
}

/**
 * CAMBIA EL COSTO DE UN INSUMO, SE RECOSTEAN LAS RECETAS QUE LO USAN (29-11-2026).
 *
 * Escucha el cambio de costo de cualquier producto (la compra, su anulación,
 * la nota de crédito del proveedor, el cambio a mano o la planilla) y recostea
 * los productos con receta que lo llevan. Ver `RecostearRecetasQueUsanUseCase`.
 *
 * El cambio que hizo la propia receta (`origen: receta`) no se vuelve a mirar:
 * el recosteo ya bajó por las sub recetas, y escucharlo daría vueltas sin fin
 * con una receta circular.
 */
@Injectable()
export class OnCostoActualizadoRecostearRecetasHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly recostear: RecostearRecetasQueUsanUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.costo-actualizado', (evento) =>
      this.manejar(evento as CostoActualizadoDTO),
    );
  }

  private async manejar(evento: CostoActualizadoDTO): Promise<void> {
    if (evento.origen === 'receta') return;
    await this.recostear.execute(evento.aggregateId);
  }
}
