import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { AplicarCobroPort } from '../../application/ports/aplicar-cobro.port';

interface ImputacionRegistradaDTO { ventaId: string; monto: number; }

/** Forma real de `CobroAnuladoEvent` (`domain/events/cobro-anulado.event.ts`). */
interface CobroAnuladoDTO extends DomainEvent {
  clienteId: string;
  cuentaDestinoId: string;
  total: number;
  imputaciones: ReadonlyArray<ImputacionRegistradaDTO>;
}

/**
 * Mirror de `OnCobroRegistradoHandler` para `cobro.anulado` (RN-10 de
 * spec.md: "un cobro puede anularse, lo que revierte el dinero de la caja y
 * re-aumenta el saldo deudor del cliente").
 *
 * LAS DOS COSAS EN UNA TRANSACCIÓN (`AplicarCobroPort.revertir`): este handler
 * hacía las dos llamadas por separado —primero debitaba la caja, después
 * volvía a cargar la cta cte— y su propio comentario confesaba que no
 * compartían transacción. Un despliegue en el medio, o un cliente sin cuenta
 * corriente (el segundo paso lanzaba `CuentaCorrienteNoEncontrada`), dejaba la
 * caja más pobre y al deudor desaparecido: un faltante en el arqueo que nadie
 * podía explicar. El camino de ida ya se había arreglado con el store atómico;
 * la vuelta se quedó como estaba hasta ahora.
 *
 * Idempotente por la referencia `{cobroId}:anulacion` (distinta del abono
 * original a propósito: son dos movimientos legítimos del mismo cobro y no se
 * deben tapar entre sí), verificada por mitad DENTRO de la transacción — una
 * anulación que quedó a medias antes de este cambio se completa sola en la
 * reentrega.
 */
@Injectable()
export class OnCobroAnuladoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCobroAnuladoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly aplicarCobro: AplicarCobroPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('cobro.anulado', (evento) => this.manejar(evento as CobroAnuladoDTO));
  }

  private async manejar(evento: CobroAnuladoDTO): Promise<void> {
    try {
      await this.aplicarCobro.revertir({
        cobroId: evento.aggregateId,
        clienteId: evento.clienteId,
        cuentaDestinoId: evento.cuentaDestinoId,
        monto: evento.total,
        concepto: `Anulación cobro ${evento.aggregateId}`,
      });
    } catch (error) {
      this.logger.error(
        `Falló revertir el cobro anulado ${evento.aggregateId} (caja + cta cte)`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
