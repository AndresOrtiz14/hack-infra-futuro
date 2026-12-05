import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { AplicarCobroPort } from '../../application/ports/aplicar-cobro.port';

interface ImputacionRegistradaDTO { ventaId: string; monto: number; }

/** Forma real de `CobroRegistradoEvent` (`domain/events/cobro-registrado.event.ts`). */
interface CobroRegistradoDTO extends DomainEvent {
  clienteId: string;
  cuentaDestinoId: string;
  medioPago: string;
  total: number;
  fechaPago: Date | string;
  imputaciones: ReadonlyArray<ImputacionRegistradaDTO>;
}

/** La `fechaPago` del evento como Date, o nada si no se entiende (queda ahora). */
function fechaDelPago(valor: Date | string | undefined | null): Date | undefined {
  if (valor === undefined || valor === null) return undefined;
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? undefined : fecha;
}

/**
 * Escucha `cobro.registrado`. `RegistrarCobroUseCase` (ver su doc-comment)
 * NO toca el saldo de la caja ni la cta cte del cliente por sí mismo — esta
 * es la política que completa ambos lados:
 * 1) acredita la caja destino (+total).
 * 2) abona la cta cte del cliente (reduce su deuda).
 *
 * LAS DOS COSAS EN UNA TRANSACCIÓN (`AplicarCobroAtomicoStore`): antes eran dos
 * escrituras separadas y la idempotencia no las hacía atómicas. Escenario real:
 * la caja se acreditaba, el abono a la cta cte lanzaba (el cliente no tenía
 * cuenta abierta), el `POST /cobros` respondía 201 igual, y el reintento del
 * outbox hacía no-op en la caja y volvía a lanzar en la cuenta, con backoff,
 * para siempre. Estado final permanente: la plata entró y la deuda del cliente
 * nunca bajó — al cliente le seguían cobrando algo que ya había pagado.
 *
 * Idempotente por la referencia `cobro:{id}` sobre la caja, chequeada bajo
 * lock: como las dos mitades viajan juntas, que la caja tenga el movimiento
 * significa que el cobro se aplicó entero.
 */
@Injectable()
export class OnCobroRegistradoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCobroRegistradoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly aplicarCobro: AplicarCobroPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('cobro.registrado', (evento) => this.manejar(evento as CobroRegistradoDTO));
  }

  private async manejar(evento: CobroRegistradoDTO): Promise<void> {
    try {
      // La cuenta destino inexistente o apagada NO es un resultado: el store
      // lanza con `ErrorDefinitivoDeEvento` en la cadena de `cause` y el buzón
      // fracasa la fila de inmediato, con aviso. Antes "no existe" se devolvía
      // como estado, este handler solo lo logueaba, y el buzón marcaba el
      // evento como publicado: el cobro quedaba "pagado" sin que la plata
      // entrara a ninguna caja, y la única pista era una línea de log.
      await this.aplicarCobro.aplicar({
        cobroId: evento.aggregateId,
        clienteId: evento.clienteId,
        cuentaDestinoId: evento.cuentaDestinoId,
        monto: evento.total,
        // El medio de pago ya venía en el evento y se descartaba: sin él, el
        // arqueo no podía distinguir la plata del cajón de la que entró por
        // tarjeta, y el conteo nunca cuadraba.
        medioPago: evento.medioPago,
        concepto: `Cobro ${evento.aggregateId}`,
        // EL MOVIMIENTO DE CAJA, A LA HORA DEL PAGO. Antes quedaba con la hora
        // en que corría este handler, y el arqueo cuenta los movimientos por
        // esa columna: un cobro de la venta de la caja instalada, que sube
        // horas después con su hora real, dejaba el cobro en un turno y la
        // plata en otro. Desde el buzón la fecha llega como texto (JSON).
        fecha: fechaDelPago(evento.fechaPago),
      });
    } catch (error) {
      this.logger.error(
        `Falló aplicar el cobro ${evento.aggregateId} (caja + cta cte)`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }
  }
}
