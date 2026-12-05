import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { diaChileno } from '@shared/domain/dia-chileno';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { FolioAnuladoRepository } from '../../domain/repositories/folio-anulado.repository';

/** Lo que fiscal lee de `comprobante.anulado` (ventas), por nombre y sin importar la clase. */
interface VentaAnuladaEvent extends DomainEvent {
  folio?: number;
}

/**
 * LA VENTA QUE EL SII RECHAZÓ Y SE ANULÓ DEJA SU FOLIO ANOTADO COMO ANULADO.
 *
 * Un documento rechazado no existe para el SII y su folio quedó gastado. Si
 * la venta se anula en vez de volver a mandarse, ese folio no va a tener nunca
 * un documento válido: queda en el registro de anulados, con su documento, que
 * es lo mismo que pasa con el folio que se quema al volver a mandar.
 *
 * Lo que NO hace es cambiar el resumen diario de boletas: si este folio va
 * como anulado en ese resumen está preguntado al contador (pregunta 1 a
 * Camilo), y el resumen hoy está apagado. Queda anotado para cuando se decida.
 *
 * Solo la venta con número y con documento rechazado: el borrador descartado
 * no tiene folio, y una venta que nunca salió al SII tampoco. Idempotente por
 * el único (tenant, tipo, folio) del registro.
 */
@Injectable()
export class VentaAnuladaHandler implements OnModuleInit {
  private readonly logger = new Logger(VentaAnuladaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly documentos: DocumentoTributarioRepository,
    private readonly anulados: FolioAnuladoRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.anulado', (evento) => this.manejar(evento));
  }

  async manejar(evento: VentaAnuladaEvent): Promise<void> {
    if (!(typeof evento.folio === 'number' && evento.folio > 0)) return;
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(evento.aggregateId));
    if (documento === null || !documento.estado.esRechazado() || documento.folio === null) return;

    const cuando = new Date(evento.occurredOn);
    const registrado = await this.anulados.registrarUnaVez({
      tipoDte: documento.tipoDte.codigo,
      folio: documento.folio.valor,
      dia: diaChileno(cuando),
      motivo: 'venta anulada tras el rechazo del SII',
      anuladoEn: cuando,
      dteId: documento.id.toString(),
    });
    if (registrado) {
      this.logger.log(
        `Folio ${documento.folio.valor} (DTE ${documento.tipoDte.codigo}) anotado como anulado: la venta ${evento.aggregateId} se anuló tras el rechazo del SII.`,
      );
    }
  }
}
