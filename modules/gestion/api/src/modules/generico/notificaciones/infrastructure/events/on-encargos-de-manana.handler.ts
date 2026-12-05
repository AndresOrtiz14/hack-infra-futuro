import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';

interface EncargosDeMananaEvent extends DomainEvent {
  sucursalId: string;
  local: string;
  dia: string;
  encargos: Array<{ cliente: string; que: string }>;
}

/** Un aviso por local y por día: la ventana cubre el día entero, aunque el cron insista cada hora. */
const VENTANA_POR_DIA_MINUTOS = 24 * 60;
/** Cuántos encargos se nombran en el aviso; el resto, en Encargos. */
const NOMBRADOS = 5;

/**
 * Escucha `ventas.encargos-de-manana` (24-10-2026) y lo pone en la campana del
 * dueño: "Mañana se retiran 3 encargos", con quién y qué lleva cada uno. La
 * referencia es el local y el día: el cron que corre cada hora no lo repite.
 */
@Injectable()
export class OnEncargosDeMananaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnEncargosDeMananaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('ventas.encargos-de-manana', (evento) => this.manejar(evento as EncargosDeMananaEvent));
  }

  async manejar(evento: EncargosDeMananaEvent): Promise<void> {
    const referenciaId = `encargos-de-manana:${evento.aggregateId}`;
    if (await this.notificaciones.existeReciente('encargos_de_manana', referenciaId, VENTANA_POR_DIA_MINUTOS)) {
      this.logger.debug(`Aviso de encargos de mañana ya emitido (${evento.aggregateId}); se omite duplicado.`);
      return;
    }
    const cuantos = evento.encargos.length;
    const nombrados = evento.encargos.slice(0, NOMBRADOS).map((e) => (e.que ? `${e.cliente}: ${e.que}` : e.cliente));
    const resto = cuantos - nombrados.length;
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'encargos_de_manana',
      titulo: cuantos === 1 ? `Mañana se retira 1 encargo en ${evento.local}` : `Mañana se retiran ${cuantos} encargos en ${evento.local}`,
      mensaje: `${nombrados.join('. ')}.${resto > 0 ? ` Y ${resto} más: míralos en Encargos.` : ''}`,
      referenciaId,
      datosContexto: { dia: evento.dia, cuantos },
      // En la campana del dueño: el que decide qué se prepara y qué se compra.
      soloAdministradores: true,
      sucursalId: evento.sucursalId,
    });
  }
}
