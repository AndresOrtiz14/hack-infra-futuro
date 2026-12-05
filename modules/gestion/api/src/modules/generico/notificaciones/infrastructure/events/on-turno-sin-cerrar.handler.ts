import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';

interface TurnoSinCerrarEvent extends DomainEvent {
  sucursalId: string;
  local: string;
  horaDeCierre: string;
  horaActual: string;
}

/** Un turno se avisa una sola vez: la ventana cubre el día entero, por si el cron insiste. */
const VENTANA_POR_TURNO_MINUTOS = 24 * 60;

/**
 * Escucha `caja.turno-sin-cerrar` (tesorería, C5-RF2) y lo convierte en un
 * aviso al dueño: "La caja de {local} sigue abierta y son las {hora}". La
 * referencia es el id del turno: dos entregas del mismo evento (camino
 * rápido + outbox, o el cron insistiendo) no crean dos avisos.
 */
@Injectable()
export class OnTurnoSinCerrarHandler implements OnModuleInit {
  private readonly logger = new Logger(OnTurnoSinCerrarHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('caja.turno-sin-cerrar', (evento) => this.manejar(evento as TurnoSinCerrarEvent));
  }

  async manejar(evento: TurnoSinCerrarEvent): Promise<void> {
    const referenciaId = `turno-sin-cerrar:${evento.aggregateId}`;
    if (await this.notificaciones.existeReciente('caja_sin_cerrar', referenciaId, VENTANA_POR_TURNO_MINUTOS)) {
      this.logger.debug(`Aviso de turno sin cerrar ya emitido (${evento.aggregateId}); se omite duplicado.`);
      return;
    }
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'caja_sin_cerrar',
      titulo: `La caja de ${evento.local} sigue abierta y son las ${evento.horaActual}`,
      mensaje: `El local cierra a las ${evento.horaDeCierre}. Cierra la caja para que el día quede cuadrado.`,
      referenciaId,
      // Lo ve quien está en ese local (puede cerrarla) y quien mira todos.
      sucursalId: evento.sucursalId,
    });
  }
}
