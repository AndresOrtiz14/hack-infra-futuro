import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import {
  DatosDeFoliosPorAcabarse,
  correoDeFoliosPorAcabarse,
  textoDelAvisoDeFolios,
} from '../../application/aviso-de-folios';

interface FoliosPorAcabarseEvent extends DomainEvent, DatosDeFoliosPorAcabarse {
  /** Identifica el juego de folios avisado: cargar folios nuevos lo cambia. */
  juego: string;
}

/**
 * Escucha `folios.por_acabarse` (fiscal, O5-RF3): un aviso en la campana para los
 * administradores y un correo al dueño.
 *
 * Fiscal ya garantiza un evento por nivel por juego de folios. Lo que cuida acá
 * es la doble entrega del bus (camino rápido + buzón): la notificación entra una
 * vez por el índice único, y el correo sale SOLO si la notificación se creó en
 * esta entrega. Si el correo falla, queda en el log y el aviso sigue en la
 * campana: no se reintenta, para no mandarle el mismo correo dos veces.
 */
@Injectable()
export class OnFoliosPorAcabarseHandler implements OnModuleInit {
  private readonly logger = new Logger(OnFoliosPorAcabarseHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
    private readonly correo: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('folios.por_acabarse', (evento) => this.manejar(evento as FoliosPorAcabarseEvent));
  }

  async manejar(evento: FoliosPorAcabarseEvent): Promise<void> {
    const { titulo, mensaje } = textoDelAvisoDeFolios(evento);
    const { creada } = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'folios_por_acabarse',
      titulo,
      mensaje,
      referenciaId: `folios:${evento.tipoDte}:${evento.nivel}:${evento.juego}`,
    });
    if (!creada) {
      return;
    }
    try {
      const dueno = await this.dueno.buscar();
      if (dueno === null) {
        this.logger.warn(`El negocio ${TenantContext.currentTenantId()} no tiene correo: el aviso de folios quedó solo en la campana.`);
        return;
      }
      await this.correo.enviar(correoDeFoliosPorAcabarse(dueno, evento));
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el correo de folios por acabarse del negocio ${TenantContext.currentTenantId()}: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
