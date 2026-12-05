import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CargarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/cargar-cuenta-corriente.use-case';

interface MoneyDTO { pesos: number; }
interface TotalesComprobanteDTO { total: MoneyDTO; }
interface SnapshotFiscalDTO {
  fechaEmision: Date | string;
  totales: TotalesComprobanteDTO;
}

/** Forma real de `ComprobanteEmitido` (`modules/core/ventas/domain/events/comprobante-emitido.event.ts`). */
interface ComprobanteEmitidoDTO extends DomainEvent {
  clienteId: string;
  tipoDocumento: string;
  numero: number;
  snapshot: SnapshotFiscalDTO;
}

/**
 * Escucha `comprobante.emitido` (módulo `ventas`) y carga la deuda del
 * cliente por el total del documento (spec.md: "Registra Cargo (+) en la Cta
 * Cte del cliente"). `referenciaId` = id del comprobante — idempotente vía
 * `CargarCuentaCorrienteUseCase` (no vuelve a cargar el mismo comprobante).
 */
@Injectable()
export class OnComprobanteEmitidoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnComprobanteEmitidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly cargarCtaCte: CargarCuentaCorrienteUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.emitido', (evento) => this.manejar(evento as ComprobanteEmitidoDTO));
  }

  private async manejar(evento: ComprobanteEmitidoDTO): Promise<void> {
    try {
      await this.cargarCtaCte.execute({
        clienteId: evento.clienteId,
        monto: evento.snapshot.totales.total.pesos,
        origen: 'venta',
        referenciaId: evento.aggregateId,
        fecha: new Date(evento.snapshot.fechaEmision),
      });
    } catch (error) {
      this.logger.error(
        `Falló el cargo en cta cte por el comprobante ${evento.aggregateId} (cliente ${evento.clienteId})`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
