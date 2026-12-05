import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CargarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/cargar-cuenta-corriente.use-case';
import { ConsultarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/consultar-cuenta-corriente.use-case';

interface MoneyDTO { pesos: number; }
interface TotalesComprobanteDTO { total: MoneyDTO; }
interface SnapshotFiscalDTO { totales: TotalesComprobanteDTO; }

/**
 * Forma real de `NotaDebitoEmitida`
 * (`modules/core/ventas/domain/events/nota-debito-emitida.event.ts`): igual
 * que la NC, trae `comprobanteId` + su propio `snapshot.totales` pero NO
 * `clienteId` — mismo mecanismo de resolución vía el kardex.
 */
interface NotaDebitoEmitidaDTO extends DomainEvent {
  comprobanteId: string;
  numero: number;
  motivo: string;
  snapshot: SnapshotFiscalDTO;
  /** Cómo se pagó la venta original. Ausente en los eventos de antes del 24-10-2026. */
  formaPagoDelOriginal?: string;
}

/**
 * Escucha `nota-debito.emitida` (módulo `ventas`) y aumenta la deuda del
 * cliente por el total de la ND (spec.md: "Registra Cargo (+). Aumenta deuda
 * por recargos."). Idempotente vía `CargarCuentaCorrienteUseCase`
 * (referenciaId = id de la ND, único).
 *
 * TAMBIÉN SI LA VENTA SE PAGÓ AL CONTADO, igual que una venta al contado: el
 * cargo y, al emitirla, el cobro con el medio que eligió el cliente (lo
 * registra la pantalla de Notas de débito con `POST /cobros` contra la nota),
 * que lo deja en cero y mete la plata a la caja. Hasta el 24-10-2026 la nota
 * sobre una venta al contado salía sin anotar nada: el SII recibía el IVA y la
 * plata no entraba en ninguna parte, ni se podía cobrar. Si el cobro no llega
 * (se cortó la conexión), la nota queda en la libreta del cliente, a la vista y
 * para cobrarla, en vez de perderse.
 */
@Injectable()
export class OnNotaDebitoEmitidaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnNotaDebitoEmitidaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly consultarCtaCte: ConsultarCuentaCorrienteUseCase,
    private readonly cargarCtaCte: CargarCuentaCorrienteUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('nota-debito.emitida', (evento) => this.manejar(evento as NotaDebitoEmitidaDTO));
  }

  async manejar(evento: NotaDebitoEmitidaDTO): Promise<void> {
    try {
      const cuenta = await this.consultarCtaCte.execute({ referenciaId: evento.comprobanteId });
      if (cuenta == null) {
        this.logger.warn(
          `Nota de débito ${evento.aggregateId} referencia el comprobante ${evento.comprobanteId}, que no tiene cta cte conocida; se ignora`,
        );
        return;
      }
      await this.cargarCtaCte.execute({
        clienteId: cuenta.clienteId,
        monto: evento.snapshot.totales.total.pesos,
        origen: 'nd',
        referenciaId: evento.aggregateId,
      });
    } catch (error) {
      this.logger.error(
        `Falló el cargo en cta cte por la nota de débito ${evento.aggregateId}`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
