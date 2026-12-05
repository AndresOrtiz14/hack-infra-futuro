import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { DatosDelRechazo, pantallaDelRechazo, textoDelAvisoDeRechazo } from '../../application/aviso-de-boleta-rechazada';
import { mandarAvisoCritico } from './mandar-aviso-critico';

interface DteRechazadoEvent extends DomainEvent, DatosDelRechazo {
  documentoOrigenId: string;
}

/**
 * Escucha `dte.rechazado` (fiscal) y le avisa al negocio: "El SII no aceptó la
 * boleta N° 123: motivo. Ábrela para corregirla" (punto 2).
 *
 * Antes el rechazo solo cambiaba el estado de la venta: nadie se enteraba
 * hasta que alguien abría justo esa venta.
 *
 * UN AVISO POR ENVÍO, NO POR BOLETA: cuando el SII rechaza un sobre entero
 * llegan tantos rechazos como boletas traía, y treinta avisos iguales no se
 * leen. La referencia es el sobre; el índice único de la campana (tenant,
 * tipo, referencia y día) deja entrar al primero y descarta el resto, y
 * también la doble entrega del bus.
 *
 * Y POR CORREO AL DUEÑO (29-11-2026): una boleta rechazada es una venta que no
 * llegó al SII, y en la campana solo la veía el que entraba a la aplicación.
 * El correo sale solo cuando el aviso se creó en esta entrega, así que también
 * es uno por envío.
 */
@Injectable()
export class OnDteRechazadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnDteRechazadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno?: DuenoDelNegocioPort,
    private readonly correo?: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('dte.rechazado', (evento) => this.manejar(evento as DteRechazadoEvent));
  }

  async manejar(evento: DteRechazadoEvent): Promise<void> {
    const { titulo, mensaje } = textoDelAvisoDeRechazo(evento);
    const { creada } = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'documento_rechazado',
      titulo,
      mensaje,
      datosContexto: { documentoOrigenId: evento.documentoOrigenId, tipoDte: evento.tipoDte, folio: evento.folio },
      referenciaId: `sii-rechazo:${evento.sobreId ?? evento.aggregateId}`,
    });
    if (creada) {
      await mandarAvisoCritico(this.logger, this.dueno, this.correo, {
        titulo,
        mensaje,
        ...pantallaDelRechazo(evento.tipoDte),
      });
    }
  }
}
