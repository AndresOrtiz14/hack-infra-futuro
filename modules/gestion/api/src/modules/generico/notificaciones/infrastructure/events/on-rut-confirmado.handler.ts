import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { VENTANA_IDEMPOTENCIA_MINUTOS } from './ventana-idempotencia';

interface RutConfirmadoEvent extends DomainEvent {
  rut: string;
  origen: string;
  razonSocialSii: string | null;
}

/** Cómo se probó, en palabras del comerciante y no del sistema. */
const EXPLICACION: Record<string, string> = {
  padron_dte: 'Ya figuras en el registro de facturación electrónica del SII.',
  caf: 'Los folios que cargaste están a tu nombre.',
  dte_aceptado: 'El SII aceptó tu primer documento.',
};

/**
 * Escucha `negocio.rut_confirmado` (`soporte/tenancy`).
 *
 * ESTO EXISTE POR EL QUE RECIÉN PARTE. Carga su RUT, el SII todavía no lo tiene
 * porque no pidió la autorización, y el sistema lo va reconsultando solo una vez
 * por semana. Cuando el SII finalmente lo reconoce, el comerciante está
 * atendiendo, no mirando la pantalla de configuración: si no le avisamos, no se
 * entera de que ya puede emitir.
 */
@Injectable()
export class OnRutConfirmadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnRutConfirmadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('negocio.rut_confirmado', (evento) =>
      this.manejar(evento as RutConfirmadoEvent),
    );
  }

  private async manejar(evento: RutConfirmadoEvent): Promise<void> {
    // La referencia es el RUT: si el mismo RUT se confirma de nuevo (reintento
    // del outbox, doble entrega) no se avisa dos veces.
    const referenciaId = evento.rut;
    const yaExiste = await this.notificaciones.existeReciente(
      'sistema',
      referenciaId,
      VENTANA_IDEMPOTENCIA_MINUTOS,
    );
    if (yaExiste) {
      this.logger.debug(`Aviso de RUT confirmado ya emitido para ${evento.rut}; se omite duplicado.`);
      return;
    }

    const detalle = EXPLICACION[evento.origen] ?? 'El SII reconoció tu RUT.';
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'sistema',
      titulo: 'El SII confirmó el RUT de tu negocio',
      mensaje:
        evento.razonSocialSii !== null
          ? `${detalle} Te tiene registrado como ${evento.razonSocialSii}.`
          : detalle,
      referenciaId,
    });
  }
}
