import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { VENTANA_IDEMPOTENCIA_MINUTOS } from './ventana-idempotencia';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { mandarAvisoCritico } from './mandar-aviso-critico';

interface CertificadoPorVencerEvent extends DomainEvent {
  rutContribuyente: string;
  nivel: number;
  diasParaVencer: number;
}

/**
 * Escucha `certificado.por_vencer` (fiscal, ver
 * `src/modules/core/fiscal/domain/events/certificado-por-vencer.event.ts`,
 * emitido desde `CertificadoDigital.evaluarAlertaVencimiento` en
 * `certificado-digital.entity.ts`). Mismo criterio de idempotencia que CAF:
 * un peldaño de alerta distinto para el mismo certificado es una notificación
 * nueva, no un duplicado.
 *
 * Sin certificado no sale ninguna boleta: lo ven los administradores (por su
 * tipo) y va también al correo del dueño, una vez por peldaño.
 */
@Injectable()
export class OnCertificadoPorVencerHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCertificadoPorVencerHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
    private readonly dueno?: DuenoDelNegocioPort,
    private readonly correo?: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('certificado.por_vencer', (evento) => this.manejar(evento as CertificadoPorVencerEvent));
  }

  private async manejar(evento: CertificadoPorVencerEvent): Promise<void> {
    const referenciaId = `${evento.aggregateId}:${evento.nivel}`;
    const yaExiste = await this.notificaciones.existeReciente(
      'certificado_por_vencer',
      referenciaId,
      VENTANA_IDEMPOTENCIA_MINUTOS,
    );
    if (yaExiste) {
      this.logger.debug(`Notificación de certificado por vencer ya emitida recientemente (RUT ${evento.rutContribuyente}, nivel ${evento.nivel}); se omite duplicado.`);
      return;
    }
    const titulo = 'El certificado digital expira pronto';
    const mensaje = `RUT ${evento.rutContribuyente}: vence en ${evento.diasParaVencer} días.`;
    const resultado = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'certificado_por_vencer',
      titulo,
      mensaje,
      referenciaId,
    });
    if (resultado?.creada) {
      await mandarAvisoCritico(this.logger, this.dueno, this.correo, {
        titulo,
        mensaje: `${mensaje} Sin certificado vigente no se puede emitir ninguna boleta: renuévalo y cárgalo en Configuración, pestaña SII.`,
        ruta: '/configuracion?pestana=sii',
        boton: 'Ir a Configuración',
      });
    }
  }
}
