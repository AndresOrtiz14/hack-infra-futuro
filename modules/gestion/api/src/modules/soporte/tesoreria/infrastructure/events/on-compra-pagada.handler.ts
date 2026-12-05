import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { AplicarMovimientoCuentaUseCase } from '../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { pesosDesde } from './money-dto';

/** Forma real de `CompraPagada` (`modules/soporte/compras/domain/events/compra-pagada.event.ts`). */
interface CompraPagadaDTO extends DomainEvent {
  proveedorId: string;
  cuentaId: string;
  medioPago: string;
  total: unknown;
}

/**
 * Escucha `compra.pagada` (módulo `compras`) y descuenta el saldo de la caja
 * con que se pagó la factura — el docstring de `FacturaCompra.pagar` promete
 * exactamente esto ("tesoreria descuenta el saldo de la cuenta") pero nadie
 * estaba suscrito al evento (hallazgo de auditoría: "pagos de compras y
 * gastos nunca descuentan el saldo de la cuenta").
 *
 * Idempotente por `referenciaId` = `compra:{facturaId}`, delegado en
 * `AplicarMovimientoCuentaUseCase` (que ahora consulta
 * `MovimientoCuentaRepository.existeConReferencia` antes de aplicar — mismo
 * mecanismo que `OnCompraIngresadaHandler` usa en `inventario` para el mismo
 * problema: `Cuenta` no tenía kardex propio para chequear duplicados, a
 * diferencia de `CuentaCorrienteCliente`).
 *
 * `compra.anulada` NO se escucha acá a propósito: el dominio de `compras`
 * (`FacturaCompra.anular`, RN-11) solo permite anular una factura PENDIENTE
 * — una factura ya pagada (`estado === PAGADA`) no se puede anular — así que
 * `compra.anulada` nunca puede referirse a una factura con `cuentaId`
 * asignado. No hay saldo que revertir por ese evento.
 */
@Injectable()
export class OnCompraPagadaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCompraPagadaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly aplicarMovimientoCuenta: AplicarMovimientoCuentaUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('compra.pagada', (evento) => this.manejar(evento as CompraPagadaDTO));
  }

  private async manejar(evento: CompraPagadaDTO): Promise<void> {
    if (evento.cuentaId == null || evento.cuentaId === '') {
      this.logger.warn(`Compra ${evento.aggregateId} pagada sin cuentaId (pago no bancarizado); se ignora`);
      return;
    }
    try {
      await this.aplicarMovimientoCuenta.execute({
        cuentaId: evento.cuentaId,
        delta: -pesosDesde(evento.total),
        concepto: `Pago compra ${evento.aggregateId}`,
        // Sin el medio, el arqueo contaba el pago como efectivo: pagar una
        // factura por transferencia desde la Caja le restaba al cajón plata
        // que nunca salió de ahí, y el cierre mostraba un faltante falso.
        medioPago: evento.medioPago,
        referenciaId: `compra:${evento.aggregateId}`,
      });
    } catch (error) {
      this.logger.error(
        `Falló descontar el pago de la compra ${evento.aggregateId} (cuenta ${evento.cuentaId})`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
