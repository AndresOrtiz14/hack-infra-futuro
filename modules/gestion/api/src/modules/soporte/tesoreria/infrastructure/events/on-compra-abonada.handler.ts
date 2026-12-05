import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { AplicarMovimientoCuentaUseCase } from '../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { pesosDesde } from './money-dto';

/** Forma real de `CompraAbonada` (`modules/soporte/compras/domain/events/compra-abonada.event.ts`). */
interface CompraAbonadaDTO extends DomainEvent {
  abonoId: string;
  cuentaId: string;
  medioPago: string;
  monto: unknown;
}

/**
 * Escucha `compra.abonada` (un pago parcial a la factura del proveedor) y lo
 * descuenta de la cuenta con que se pagó, igual que `OnCompraPagadaHandler`
 * con el pago entero.
 *
 * Idempotente por `referenciaId` = `compra:{facturaId}:abono:{abonoId}`: cada
 * abono tiene la suya. Con la del pago entero (`compra:{facturaId}`) el segundo
 * abono de la misma factura se habría reconocido como repetido y no habría
 * salido de la caja.
 */
@Injectable()
export class OnCompraAbonadaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCompraAbonadaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly aplicarMovimientoCuenta: AplicarMovimientoCuentaUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('compra.abonada', (evento) => this.manejar(evento as CompraAbonadaDTO));
  }

  private async manejar(evento: CompraAbonadaDTO): Promise<void> {
    try {
      await this.aplicarMovimientoCuenta.execute({
        cuentaId: evento.cuentaId,
        delta: -pesosDesde(evento.monto),
        concepto: `Abono compra ${evento.aggregateId}`,
        medioPago: evento.medioPago,
        referenciaId: `compra:${evento.aggregateId}:abono:${evento.abonoId}`,
      });
    } catch (error) {
      this.logger.error(
        `Falló descontar el abono ${evento.abonoId} de la compra ${evento.aggregateId} (cuenta ${evento.cuentaId})`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
