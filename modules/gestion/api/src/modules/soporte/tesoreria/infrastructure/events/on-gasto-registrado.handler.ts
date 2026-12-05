import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AnotarMovimientoDeGastoUseCase } from '../../application/cuenta/anotar-movimiento-de-gasto.use-case';
import { pesosDesde } from './money-dto';

/** Forma real de `GastoRegistrado` (`modules/soporte/compras/domain/events/gasto-registrado.event.ts`). */
interface GastoRegistradoDTO extends DomainEvent {
  categoriaId: string;
  cuentaId: string;
  medioPago: string;
  monto: unknown;
  /** El local del gasto; `null` = General. Ausente en los eventos de antes. */
  sucursalId?: string | null;
  /** El día del gasto. Ausente en los eventos de antes: se anota como siempre. */
  diaDelGasto?: string | null;
}

/**
 * Escucha `gasto.registrado` (módulo `compras`) y descuenta el saldo de la
 * caja con que se pagó el gasto — el docstring de `Gasto` promete esto
 * ("ya salió la plata de la cuenta de tesorería") pero nadie estaba
 * suscrito (hallazgo de auditoría, ver `on-compra-pagada.handler.ts`).
 *
 * Idempotente por `referenciaId` = `gasto:{gastoId}` (ver docstring de
 * `AplicarMovimientoCuentaUseCase`).
 */
@Injectable()
export class OnGastoRegistradoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnGastoRegistradoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly anotarMovimientoDeGasto: AnotarMovimientoDeGastoUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('gasto.registrado', (evento) => this.manejar(evento as GastoRegistradoDTO));
  }

  private async manejar(evento: GastoRegistradoDTO): Promise<void> {
    if (evento.cuentaId == null || evento.cuentaId === '') {
      this.logger.warn(`Gasto ${evento.aggregateId} registrado sin cuentaId (pago no bancarizado); se ignora`);
      return;
    }
    try {
      // Un gasto de un día que ya se cerró contando el cajón no se descuenta
      // del turno de hoy (ver `AnotarMovimientoDeGastoUseCase`).
      await this.enElLocalDelGasto(evento, () => this.anotarMovimientoDeGasto.execute({
        cuentaId: evento.cuentaId,
        delta: -pesosDesde(evento.monto),
        concepto: `Gasto ${evento.aggregateId}`,
        // `compras` habla otro vocabulario ('tarjeta'): el ACL lo traduce y
        // devuelve null si no lo reconoce, en vez de lanzar y dejar el gasto
        // sin descontar de la caja para siempre.
        medioPago: evento.medioPago,
        referenciaId: `gasto:${evento.aggregateId}`,
        diaDelGasto: evento.diaDelGasto ?? null,
      }));
    } catch (error) {
      this.logger.error(
        `Falló descontar el gasto ${evento.aggregateId} (cuenta ${evento.cuentaId})`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }

  /**
   * Corre parado en el local del gasto. Así el movimiento de caja queda en ese
   * local aunque el gasto se haya registrado (o anulado) desde "Todos los
   * locales", y la caja de un local se encuentra aunque la sesión esté en otro.
   * El gasto General y los eventos de antes, que no traen local, corren donde
   * esté la sesión, como siempre.
   */
  private async enElLocalDelGasto(evento: { sucursalId?: string | null }, fn: () => Promise<unknown>): Promise<void> {
    if (evento.sucursalId) {
      await SucursalContext.runEn(evento.sucursalId, fn);
      return;
    }
    await fn();
  }
}
