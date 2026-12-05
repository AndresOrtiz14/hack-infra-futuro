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

interface MoneyDTO { pesos: number; }
interface TotalesComprobanteDTO { total: MoneyDTO; }
interface SnapshotFiscalDTO { totales: TotalesComprobanteDTO; }

/**
 * Forma real de `NotaCreditoEmitida`
 * (`modules/core/ventas/domain/events/nota-credito-emitida.event.ts`): trae
 * `comprobanteId` (el documento que rectifica) y su PROPIO `snapshot.totales`
 * — pero NO trae `clienteId`. Se resuelve el cliente buscando la cuenta
 * corriente que tiene un movimiento con `referenciaId === comprobanteId` (el
 * cargo que dejó `comprobante.emitido` original).
 */
interface NotaCreditoEmitidaDTO extends DomainEvent {
  formaDevolucion?: 'efectivo' | 'tarjeta' | 'a_favor';
  comprobanteId: string;
  numero: number;
  motivo: string;
  snapshot: SnapshotFiscalDTO;
}

/**
 * Escucha `nota-credito.emitida` y liquida la devolución. Se ramifica según
 * `formaDevolucion`, y cada peso de la nota va por UN solo camino — por dos
 * sería devolverle el doble al cliente:
 *
 * - **'efectivo'**: sale plata del cajón. Registra un EGRESO en la caja del
 *   LOCAL DE LA NOTA (donde se hizo la devolución). Es el caso normal del mostrador y hasta ahora no se
 *   registraba en ningún lado: la plata salía y el arqueo del cierre daba de más
 *   todos los días que hubiera habido una devolución.
 * - **'tarjeta'**: se anuló el cobro en la máquina, con la misma tarjeta.
 *   Registra el EGRESO en la cuenta donde entró el cobro con tarjeta. El cajón
 *   no se toca: antes esta devolución salía del cajón y lo dejaba descuadrado,
 *   con la cuenta de tarjeta intacta (A8 del PRD del cobro integrado).
 * - **'a_favor'**: no sale plata; le queda saldo a favor al cliente. Rebaja su
 *   deuda en la cuenta corriente (spec.md: "Registra Abono (-)"). Es el
 *   comportamiento que había antes, y el default para las notas viejas que no
 *   tienen el dato.
 *
 * EN PLATA SALE SOLO LO QUE ENTRÓ POR ESA VENTA (P8, 12-11-2026). Si la venta
 * era fiada, nunca se cobró o se cobró a medias, lo que no entró no sale del
 * cajón ni de la tarjeta: ese resto va a la cuenta corriente, como 'a_favor'
 * (rebaja la deuda y, si sobra, queda a favor). La cuenta la hace
 * `plataQueSePuedeDevolver`. Antes el cajón quedaba en negativo y el cliente
 * seguía debiendo la venta devuelta.
 *
 * De qué cuenta sale la plata lo decide `ResolverCuentaDeDevolucionUseCase`.
 * Las tres ramas son idempotentes por referencia: la de la NC.
 */
@Injectable()
export class OnNotaCreditoEmitidaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnNotaCreditoEmitidaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly consultarCtaCte: ConsultarCuentaCorrienteUseCase,
    private readonly abonarCtaCte: AbonarCuentaCorrienteUseCase,
    private readonly aplicarMovimientoCuenta: AplicarMovimientoCuentaUseCase,
    private readonly resolverCuenta: ResolverCuentaDeDevolucionUseCase,
    private readonly venta: VentaDevueltaPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('nota-credito.emitida', (evento) => this.manejar(evento as NotaCreditoEmitidaDTO));
  }

  private async manejar(evento: NotaCreditoEmitidaDTO): Promise<void> {
    const monto = evento.snapshot.totales.total.pesos;
    // Las notas anteriores a que existiera el dato no lo traen: 'a_favor' era
    // lo único que hacía el sistema, así que ese es el default seguro.
    const forma = evento.formaDevolucion ?? 'a_favor';
    try {
      if (forma === 'efectivo' || forma === 'tarjeta') {
        const enPlata = await this.devolverPlata(evento, forma, monto);
        if (enPlata < monto) {
          await this.dejarAFavor(evento, monto - enPlata);
        }
        return;
      }
      await this.dejarAFavor(evento, monto);
    } catch (error) {
      this.logger.error(
        `Falló la devolución (${forma}) por la nota de crédito ${evento.aggregateId}`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }

  /**
   * Sale plata: egreso en la cuenta por donde de verdad se devolvió, hasta lo
   * que entró por la venta. Devuelve cuánto salió en plata.
   */
  private async devolverPlata(
    evento: NotaCreditoEmitidaDTO,
    forma: 'efectivo' | 'tarjeta',
    monto: number,
  ): Promise<number> {
    // PARADO EN EL LOCAL DE LA NOTA, que es donde se hizo la devolución: la
    // plata sale del cajón de ese mostrador, el mismo local al que vuelve la
    // mercadería. La nota solo se emite parada en su local, así que el evento
    // llega con ese local (en el camino rápido y en el buzón).
    //
    // Las notas emitidas antes de esa regla pudieron salir desde el consolidado
    // y llegan sin local: para esas se usa el local de la venta, que es lo que
    // se hacía, porque desde ahí "la primera caja activa" podía ser la de otro
    // local. Si la venta tampoco aparece, se sigue como antes.
    const local = SucursalContext.filtro() ?? (await this.venta.localDe(evento.comprobanteId));
    const referenciaId = `nota-credito:${evento.aggregateId}`;
    const devolver = async (): Promise<number> => {
      const [cobros, devoluciones] = await Promise.all([
        this.venta.cobrosDe(evento.comprobanteId),
        this.venta.devolucionesDe(evento.comprobanteId),
      ]);
      // Reentrega del evento: esta nota ya sacó su plata. Se responde lo que
      // salió entonces, para que el resto a favor sea el mismo.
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
      const cuenta = await this.resolverCuenta.execute({ ventaId: evento.comprobanteId, forma });
      if (cuenta === null) {
        this.logger.warn(
          `Nota de crédito ${evento.aggregateId}: devolución (${forma}) sin ninguna cuenta activa donde registrarla; la plata salió sin quedar asentada.`,
        );
        return enPlata;
      }
      await this.aplicarMovimientoCuenta.execute({
        cuentaId: cuenta.cuentaId,
        delta: -enPlata,
        concepto: `Devolución nota de crédito ${evento.aggregateId}`,
        referenciaId,
        medioPago: cuenta.medio,
      });
      return enPlata;
    };
    return local === null ? devolver() : SucursalContext.runEn(local, devolver);
  }

  /** No sale plata: rebaja la deuda en su cuenta corriente y, si sobra, le queda a favor. */
  private async dejarAFavor(evento: NotaCreditoEmitidaDTO, monto: number): Promise<void> {
    const cuenta = await this.consultarCtaCte.execute({ referenciaId: evento.comprobanteId });
    if (cuenta == null) {
      this.logger.warn(
        `Nota de crédito ${evento.aggregateId} referencia el comprobante ${evento.comprobanteId}, que no tiene cta cte conocida; se ignora`,
      );
      return;
    }
    await this.abonarCtaCte.execute({
      clienteId: cuenta.clienteId,
      monto,
      origen: 'nc',
      referenciaId: evento.aggregateId,
    });
  }
}
