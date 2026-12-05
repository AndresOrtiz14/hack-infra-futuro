import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';
import { VENTANA_IDEMPOTENCIA_MINUTOS } from './ventana-idempotencia';

interface TrialVencidoEvent extends DomainEvent {
  trialHasta: Date | string;
}

/**
 * Escucha `tenant.trial-vencido` (tenancy, ver
 * `src/modules/soporte/tenancy/domain/events/trial-vencido.event.ts`) y
 * materializa la alerta comercial de fin de la prueba gratis.
 *
 * ANTES DE AVISAR SE MIRA CÓMO ESTÁ EL NEGOCIO AHORA, no lo que dice el evento:
 * el buzón puede despacharlo minutos u horas después, y si entretanto la
 * plataforma lo activó a mano o entró un pago, el aviso ya no le corresponde.
 * Lo que quedó guardado de antes lo esconde `ListarNoLeidasUseCase`.
 */
@Injectable()
export class OnTrialVencidoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnTrialVencidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
    private readonly prueba: PruebaDelNegocioPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('tenant.trial-vencido', (evento) => this.manejar(evento as TrialVencidoEvent));
  }

  private async manejar(evento: TrialVencidoEvent): Promise<void> {
    if (!(await this.prueba.quedoSinPlanPorLaPrueba(evento.aggregateId))) {
      this.logger.debug(`El tenant ${evento.aggregateId} ya no está con la prueba vencida; no se le avisa.`);
      return;
    }
    const yaExiste = await this.notificaciones.existeReciente(
      'trial_por_vencer',
      evento.aggregateId,
      VENTANA_IDEMPOTENCIA_MINUTOS,
    );
    if (yaExiste) {
      this.logger.debug(`Notificación de trial vencido ya emitida recientemente (tenant ${evento.aggregateId}); se omite duplicado.`);
      return;
    }
    // En hora de Chile: el servidor corre en UTC, y una prueba que vence a
    // medianoche UTC en Chile todavía es el día anterior.
    const fecha = new Date(evento.trialHasta).toLocaleDateString('es-CL', { timeZone: 'America/Santiago' });
    await this.crear.execute({
      tenantId: evento.aggregateId,
      tipo: 'trial_por_vencer',
      titulo: 'Se terminó tu prueba gratis',
      mensaje: `Tu prueba venció el ${fecha}. Para seguir vendiendo, elige tu plan.`,
      referenciaId: evento.aggregateId,
    });
  }
}
