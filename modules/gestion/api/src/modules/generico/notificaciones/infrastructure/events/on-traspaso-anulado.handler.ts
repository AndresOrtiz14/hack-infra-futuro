import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

/** Forma real publicada por inventario: ver `traspaso.events.ts`. */
interface TraspasoAnuladoEvent extends DomainEvent {
  numero: number;
  destinoId: string;
  origenNombre: string | null;
  yaHabiaSalido: boolean;
}

/**
 * SE ANULÓ UN TRASPASO QUE YA VENÍA EN CAMINO: aviso al local que lo esperaba
 * (re-auditoría del 19-10). La mercadería volvió al stock del origen; sin el
 * aviso, en el destino lo seguían esperando, o recibían una caja que en el
 * sistema ya no existía.
 *
 * Solo lo que ya había salido: anular un borrador no le cambia nada a nadie.
 * Uno por traspaso: la referencia es el traspaso.
 */
@Injectable()
export class OnTraspasoAnuladoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('traspaso.anulado', (evento) => this.manejar(evento as TraspasoAnuladoEvent));
  }

  async manejar(evento: TraspasoAnuladoEvent): Promise<void> {
    if (evento.yaHabiaSalido !== true) return;
    const deDonde = evento.origenNombre ? ` que venía de ${evento.origenNombre}` : '';
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'traspaso_anulado',
      titulo: `Se anuló el traspaso N° ${evento.numero}`,
      mensaje:
        `El traspaso N° ${evento.numero}${deDonde} se anuló con la clave de un administrador y la mercadería volvió a su stock. ` +
        'No lo esperes; si igual te llegó una caja, avísale al administrador antes de guardarla.',
      datosContexto: { traspasoId: evento.aggregateId, numero: evento.numero },
      referenciaId: `traspaso-anulado:${evento.aggregateId}`,
      sucursalId: evento.destinoId ?? null,
    });
  }
}
