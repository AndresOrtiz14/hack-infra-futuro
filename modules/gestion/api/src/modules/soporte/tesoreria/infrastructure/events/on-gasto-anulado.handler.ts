import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AnotarMovimientoDeGastoUseCase } from '../../application/cuenta/anotar-movimiento-de-gasto.use-case';
import { pesosDesde } from './money-dto';

/** Forma real de `GastoAnulado` (`modules/soporte/compras/domain/events/gasto-anulado.event.ts`). */
interface GastoAnuladoDTO extends DomainEvent {
  cuentaId: string;
  monto: unknown;
  /** Ausente en los eventos encolados antes de que viajara. */
  medioPago?: string;
  /** El local del gasto; `null` = General. Ausente en los eventos de antes. */
  sucursalId?: string | null;
  /** El día del gasto. Ausente en los eventos de antes: se anota como siempre. */
  diaDelGasto?: string | null;
}

/**
 * Escucha `gasto.anulado` (módulo `compras`) y repone en la caja el monto
 * del gasto anulado — el docstring de `Gasto.anular` promete esto
 * ("tesoreria reponga el monto en la cuenta"). A diferencia de
 * `compra.anulada` (ver `on-compra-pagada.handler.ts`), `GastoAnulado` SÍ
 * trae `cuentaId` y `monto` (`Gasto.anular` no tiene la restricción de
 * "solo pendiente" que sí tiene `FacturaCompra`: un gasto YA pagado se puede
 * anular, RN-15), así que el reverso acá es posible y necesario.
 *
 * Idempotente por `referenciaId` = `gasto-anulacion:{gastoId}` — distinto del
 * `gasto:{gastoId}` que usa `OnGastoRegistradoHandler`, para que ambos
 * movimientos (el egreso original y su reversa) queden en el kardex.
 */
@Injectable()
export class OnGastoAnuladoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnGastoAnuladoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly anotarMovimientoDeGasto: AnotarMovimientoDeGastoUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('gasto.anulado', (evento) => this.manejar(evento as GastoAnuladoDTO));
  }

  private async manejar(evento: GastoAnuladoDTO): Promise<void> {
    if (evento.cuentaId == null || evento.cuentaId === '') {
      this.logger.warn(`Gasto ${evento.aggregateId} anulado sin cuentaId; no hay saldo que reponer, se ignora`);
      return;
    }
    try {
      // La reposición cae donde cayó el gasto: si eso ya se contó en un
      // cierre, la caja no se toca (ver `AnotarMovimientoDeGastoUseCase`).
      await this.enElLocalDelGasto(evento, () => this.anotarMovimientoDeGasto.execute({
        cuentaId: evento.cuentaId,
        delta: pesosDesde(evento.monto),
        concepto: `Anulación gasto ${evento.aggregateId}`,
        // El mismo medio con que se pagó el gasto. Sin él, el arqueo contaba
        // la reposición como efectivo: anular un gasto pagado con tarjeta le
        // sumaba al cajón billetes que nunca salieron de ahí.
        medioPago: evento.medioPago,
        referenciaId: `gasto-anulacion:${evento.aggregateId}`,
        referenciaOriginal: `gasto:${evento.aggregateId}`,
        diaDelGasto: evento.diaDelGasto ?? null,
      }));
    } catch (error) {
      this.logger.error(
        `Falló reponer el gasto anulado ${evento.aggregateId} (cuenta ${evento.cuentaId})`,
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
