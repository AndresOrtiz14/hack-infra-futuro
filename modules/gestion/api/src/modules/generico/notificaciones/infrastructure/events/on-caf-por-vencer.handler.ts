import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { VENTANA_IDEMPOTENCIA_MINUTOS } from './ventana-idempotencia';
import { NOMBRE_DEL_DOCUMENTO } from '../../application/aviso-de-folios';

function nombreDelDocumento(tipoDte: number): string {
  return NOMBRE_DEL_DOCUMENTO[tipoDte] ?? `documento tipo ${tipoDte}`;
}

interface CafPorVencerEvent extends DomainEvent {
  tipoDte: number;
  nivel: number;
  diasParaVencer: number;
  foliosDisponibles: number;
}

/**
 * Escucha `caf.por_vencer` (fiscal, ver
 * `src/modules/core/fiscal/domain/events/caf-por-vencer.event.ts`, emitido
 * desde `Caf.evaluarAlertaVencimiento` en `caf.entity.ts`). El evento se
 * emite una vez por peldaño de alerta (60/30/15/7 días — RN-11 de fiscal), así
 * que la referencia de idempotencia combina el CAF con el peldaño: dos
 * peldaños distintos del mismo CAF SÍ deben generar notificaciones separadas.
 */
@Injectable()
export class OnCafPorVencerHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCafPorVencerHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('caf.por_vencer', (evento) => this.manejar(evento as CafPorVencerEvent));
  }

  private async manejar(evento: CafPorVencerEvent): Promise<void> {
    const referenciaId = `${evento.aggregateId}:${evento.nivel}`;
    const yaExiste = await this.notificaciones.existeReciente(
      'caf_por_vencer',
      referenciaId,
      VENTANA_IDEMPOTENCIA_MINUTOS,
    );
    if (yaExiste) {
      this.logger.debug(`Notificación de CAF por vencer ya emitida recientemente (CAF ${evento.aggregateId}, nivel ${evento.nivel}); se omite duplicado.`);
      return;
    }
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'caf_por_vencer',
      // Por el documento de verdad: decía "facturas" y "Tipo DTE 39" aunque
      // fueran los folios de boleta.
      titulo: `Los folios de ${nombreDelDocumento(evento.tipoDte)} vencen en ${evento.diasParaVencer} días`,
      mensaje: `Quedan ${evento.foliosDisponibles} folios de ${nombreDelDocumento(evento.tipoDte)} sin usar. Pide folios nuevos al SII antes de que venzan.`,
      referenciaId,
    });
  }
}
