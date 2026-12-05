import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

interface PlanPorVencerEvent extends DomainEvent {
  umbral: number;
  referenciaId: string;
  titulo: string;
  mensaje: string;
  destinatarios: string[];
}

/**
 * Escucha `tenant.plan-por-vencer` (tenancy, O2-RF8) y deja el aviso en la
 * campanita de cada administrador: "Te quedan 3 días de prueba".
 *
 * Uno por administrador y no uno para todo el negocio: el aviso es para quien
 * puede pagar; el cajero no tiene qué hacer con él. Si el evento no trae
 * destinatarios, va para todo el negocio antes que perderse.
 *
 * Idempotente por la referencia (una por umbral y por administrador): el mismo
 * evento por el camino rápido y por el buzón deja una sola notificación
 * (`crearSiNoExiste`).
 */
@Injectable()
export class OnPlanPorVencerHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('tenant.plan-por-vencer', (evento) => this.manejar(evento as PlanPorVencerEvent));
  }

  async manejar(evento: PlanPorVencerEvent): Promise<void> {
    const destinatarios: Array<string | null> =
      Array.isArray(evento.destinatarios) && evento.destinatarios.length > 0 ? evento.destinatarios : [null];
    for (const destinatarioId of destinatarios) {
      await this.crear.execute({
        tenantId: evento.aggregateId,
        tipo: 'trial_por_vencer',
        titulo: evento.titulo,
        mensaje: evento.mensaje,
        destinatarioId,
        referenciaId: destinatarioId === null ? evento.referenciaId : `${evento.referenciaId}:${destinatarioId}`,
      });
    }
  }
}
