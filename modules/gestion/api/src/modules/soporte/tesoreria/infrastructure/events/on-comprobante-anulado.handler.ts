import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AbonarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/abonar-cuenta-corriente.use-case';
import { ConsultarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/consultar-cuenta-corriente.use-case';
import { AplicarMovimientoCuentaUseCase } from '../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { ResolverCuentaDeDevolucionUseCase } from '../../application/cuenta/resolver-cuenta-de-devolucion.use-case';
import { plataQueSePuedeDevolver } from '../../application/cuenta/plata-que-se-puede-devolver';
import { VentaDevueltaPort } from '../../application/ports/venta-devuelta.port';

/**
 * Forma real de `ComprobanteAnulado`
 * (`modules/core/ventas/domain/events/comprobante-anulado.event.ts`). El borrador
 * descartado y los eventos viejos traen solo `clienteId` y `folio`; la venta
 * rechazada que se anula trae además cómo se devuelve la plata y cuánto.
 */
interface ComprobanteAnuladoDTO extends DomainEvent {
  clienteId: string;
  folio?: number;
  formaDevolucion?: 'efectivo' | 'tarjeta' | 'a_favor' | null;
  total?: number;
}

/**
 * Escucha `comprobante.anulado` (módulo `ventas`) y deshace lo que la venta
 * movió en plata. Hace UNA sola cosa, igual que la nota de crédito: hacer dos
 * sería devolverle el doble.
 *
 * - **'efectivo' o 'tarjeta'** (la venta que el SII rechazó y se anula,
 *   punto 2): sale la plata por donde se eligió, de la CAJA DEL LOCAL DE LA
 *   VENTA, con la misma regla de la nota de crédito para saber de qué cuenta
 *   (`ResolverCuentaDeDevolucionUseCase`). SALE SOLO LO QUE SE COBRÓ (#8,
 *   auditoría del 12-11): antes salía el total de la venta aunque fuera fiada
 *   o cobrada a medias. Lo cobrado y su parte del cargo ya se compensan en la
 *   cuenta corriente; lo que no se cobró se revierte ahí, como en 'a_favor'.
 * - **'a_favor' o sin forma** (lo de siempre, y el borrador): revierte el cargo
 *   que dejó la venta en la cuenta corriente (spec.md: "Registra Abono (-) en
 *   la Cta Cte. Elimina deuda."). Si la venta se había pagado, le queda saldo a
 *   favor; si era fiada, se le borra la deuda. El monto sale del propio kardex
 *   de la cuenta corriente, que es la verdad de este módulo.
 *
 * Idempotente por referencia en las dos ramas: `anulacion-venta:{id}` en la
 * caja y `{id}:anulacion` en la cuenta corriente.
 */
@Injectable()
export class OnComprobanteAnuladoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnComprobanteAnuladoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly consultarCtaCte: ConsultarCuentaCorrienteUseCase,
    private readonly abonarCtaCte: AbonarCuentaCorrienteUseCase,
    /** Opcionales para no obligar a los que solo prueban la cuenta corriente: sin ellos, como antes. */
    private readonly aplicarMovimientoCuenta?: AplicarMovimientoCuentaUseCase,
    private readonly resolverCuenta?: ResolverCuentaDeDevolucionUseCase,
    private readonly venta?: VentaDevueltaPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.anulado', (evento) => this.manejar(evento as ComprobanteAnuladoDTO));
  }

  private async manejar(evento: ComprobanteAnuladoDTO): Promise<void> {
    const forma = evento.formaDevolucion ?? null;
    try {
      if ((forma === 'efectivo' || forma === 'tarjeta') && (evento.total ?? 0) > 0) {
        const total = evento.total as number;
        const enPlata = await this.devolverPlata(evento, forma, total);
        // LO QUE UNA NOTA ANTERIOR YA DEVOLVIÓ NO SE DEVUELVE OTRA VEZ (hallazgo
        // G de la revisión del 30-11). Una nota de crédito que el SII rechazó
        // después ya le devolvió al cliente, en plata o a su cuenta: esa parte
        // de la venta ya no está cargada. Antes se revertía `total - enPlata`
        // y el cliente quedaba con saldo a favor por lo que ya tenía en la mano.
        const pendiente = total - enPlata - (await this.yaDevueltoPorSusNotas(evento));
        if (pendiente > 0) {
          await this.revertirCargo(evento, pendiente);
        }
        return;
      }
      await this.revertirCargo(evento);
    } catch (error) {
      this.logger.error(
        `Falló la devolución (${forma ?? 'cuenta corriente'}) por la anulación del comprobante ${evento.aggregateId}`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }

  /**
   * Sale plata: egreso en la cuenta por donde de verdad se devolvió, en el
   * local de la venta, hasta lo que se cobró de ella. Devuelve cuánto salió.
   */
  private async devolverPlata(evento: ComprobanteAnuladoDTO, forma: 'efectivo' | 'tarjeta', monto: number): Promise<number> {
    if (this.aplicarMovimientoCuenta === undefined || this.resolverCuenta === undefined || this.venta === undefined) {
      this.logger.warn(`Anulación de ${evento.aggregateId}: no está cableada la devolución de plata; se ignora.`);
      return monto;
    }
    const aplicar = this.aplicarMovimientoCuenta;
    const resolver = this.resolverCuenta;
    const venta = this.venta;
    const referenciaId = `anulacion-venta:${evento.aggregateId}`;
    // EN EL LOCAL DE LA VENTA: la plata entró al cajón de ese mostrador y de
    // ahí sale. La anulación la hace el administrador, muchas veces desde
    // "Todos los locales" o desde otro local, y sin esto salía de otra caja.
    const local = await venta.localDe(evento.aggregateId);
    const devolver = async (): Promise<number> => {
      const [cobros, devoluciones] = await Promise.all([
        venta.cobrosDe(evento.aggregateId),
        venta.devolucionesDe(evento.aggregateId),
      ]);
      // Reentrega: la anulación ya sacó su plata; lo que no se cobró ya se
      // revirtió o se revierte ahora con la misma referencia.
      const yaSalio = devoluciones.filter((d) => d.referenciaId === referenciaId).reduce((s, d) => s + d.monto, 0);
      if (yaSalio > 0) {
        return yaSalio;
      }
      const enPlata = plataQueSePuedeDevolver(
        forma,
        monto,
        cobros,
        devoluciones.filter((d) => d.referenciaId !== referenciaId),
      );
      if (enPlata === 0) {
        return 0;
      }
      const cuenta = await resolver.execute({ ventaId: evento.aggregateId, forma });
      if (cuenta === null) {
        this.logger.warn(
          `Anulación de la venta ${evento.aggregateId}: devolución (${forma}) sin ninguna cuenta activa donde registrarla; la plata salió sin quedar asentada.`,
        );
        return enPlata;
      }
      const numero = typeof evento.folio === 'number' && evento.folio > 0 ? ` N° ${evento.folio}` : '';
      await aplicar.execute({
        cuentaId: cuenta.cuentaId,
        delta: -enPlata,
        concepto: `Devolución por anular la venta${numero}`,
        referenciaId,
        medioPago: cuenta.medio,
      });
      return enPlata;
    };
    return local === null ? devolver() : SucursalContext.runEn(local, devolver);
  }

  /**
   * Lo que las notas de crédito de la venta ya le devolvieron al cliente: la
   * plata que salió por ellas (de la caja o de la tarjeta) y lo que dejaron en
   * su cuenta corriente. No cuenta lo de esta misma anulación.
   */
  private async yaDevueltoPorSusNotas(evento: ComprobanteAnuladoDTO): Promise<number> {
    if (this.venta === undefined) return 0;
    const referenciaAnulacion = `anulacion-venta:${evento.aggregateId}`;
    const [devoluciones, notas, cuenta] = await Promise.all([
      this.venta.devolucionesDe(evento.aggregateId),
      this.venta.notasDe(evento.aggregateId),
      this.consultarCtaCte.execute({ clienteId: evento.clienteId }),
    ]);
    const enPlata = devoluciones
      .filter((d) => d.referenciaId !== referenciaAnulacion)
      .reduce((suma, d) => suma + d.monto, 0);
    const aSuCuenta = (cuenta?.movimientos ?? [])
      .filter((m) => m.tipo === 'abono' && m.origen === 'nc' && notas.includes(m.referenciaId))
      .reduce((suma, m) => suma + m.monto, 0);
    return enPlata + aSuCuenta;
  }

  /**
   * No sale plata: se revierte el cargo de la venta en la cuenta corriente.
   * Con `hasta`, solo esa parte: la que no se cobró de una venta devuelta en plata.
   */
  private async revertirCargo(evento: ComprobanteAnuladoDTO, hasta?: number): Promise<void> {
    const referenciaReversion = `${evento.aggregateId}:anulacion`;
    const cuenta = await this.consultarCtaCte.execute({ clienteId: evento.clienteId });
    if (cuenta == null) {
      this.logger.warn(
        `Comprobante ${evento.aggregateId} anulado pero el cliente ${evento.clienteId} no tiene cta cte; se ignora`,
      );
      return;
    }
    if (cuenta.movimientos.some((m) => m.referenciaId === referenciaReversion)) {
      return; // ya revertido (idempotencia)
    }
    const cargado = cuenta.movimientos
      .filter((m) => m.referenciaId === evento.aggregateId && m.tipo === 'cargo')
      .reduce((acumulado, m) => acumulado + m.monto, 0);
    const monto = hasta === undefined ? cargado : Math.min(cargado, hasta);
    if (monto <= 0) {
      this.logger.warn(
        `No se encontró el cargo original del comprobante ${evento.aggregateId} en la cta cte del cliente ${evento.clienteId}; no hay nada que revertir`,
      );
      return;
    }
    await this.abonarCtaCte.execute({
      clienteId: evento.clienteId,
      monto,
      origen: 'anulacion',
      referenciaId: referenciaReversion,
    });
  }
}
