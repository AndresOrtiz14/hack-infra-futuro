import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import {
  DatosDeCertificadoVencido,
  correoDeCertificadoVencido,
  diaDeLaRevision,
  textoDelAvisoDeCertificadoVencido,
} from '../../application/aviso-de-certificado-vencido';

interface CertificadoVencidoEvent extends DomainEvent, DatosDeCertificadoVencido {}

/**
 * Escucha `certificado.vencido` (fiscal): el día que vence el certificado, y
 * cada día mientras siga vencido, un aviso en la campana de cada
 * administrador y un correo al dueño.
 *
 * A LOS ADMINISTRADORES, igual que el cobro rechazado: renovar el certificado
 * es trámite del dueño, el cajero no tiene qué hacer con eso. Sin
 * administradores activos va para todo el negocio antes que perderse.
 *
 * UNA VEZ POR DÍA. La referencia lleva el día de Chile de la revisión: la doble
 * entrega del bus (camino rápido + buzón) cae el mismo día y deja un solo
 * aviso; el día siguiente entra otro, que es lo que se quiere mientras no lo
 * renueve. El correo sale solo si algún aviso se creó en esta entrega.
 */
@Injectable()
export class OnCertificadoVencidoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCertificadoVencidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
    private readonly correo: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('certificado.vencido', (evento) => this.manejar(evento as CertificadoVencidoEvent));
  }

  async manejar(evento: CertificadoVencidoEvent): Promise<void> {
    const ahora = new Date(evento.occurredOn);
    const { titulo, mensaje } = textoDelAvisoDeCertificadoVencido(evento, ahora);
    const referencia = `certificado-vencido:${evento.aggregateId}:${diaDeLaRevision(ahora)}`;
    const administradores = await this.dueno.administradoresActivos();
    const destinatarios: Array<string | null> = administradores.length > 0 ? administradores : [null];
    let alguna = false;
    for (const destinatarioId of destinatarios) {
      const { creada } = await this.crear.execute({
        tenantId: TenantContext.currentTenantId(),
        tipo: 'certificado_por_vencer',
        titulo,
        mensaje,
        destinatarioId,
        referenciaId: destinatarioId === null ? referencia : `${referencia}:${destinatarioId}`,
      });
      alguna = alguna || creada;
    }
    if (!alguna) {
      return;
    }
    try {
      const dueno = await this.dueno.buscar();
      if (dueno === null) {
        this.logger.warn(
          `El negocio ${TenantContext.currentTenantId()} no tiene correo: el aviso de certificado vencido quedó solo en la campana.`,
        );
        return;
      }
      await this.correo.enviar(correoDeCertificadoVencido(dueno, evento, ahora));
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el correo de certificado vencido del negocio ${TenantContext.currentTenantId()}: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
