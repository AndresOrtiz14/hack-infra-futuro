import { Injectable } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { EventPublisher } from '@shared/application/event-publisher';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';

export type DomainEventHandler = (event: DomainEvent) => Promise<void> | void;

/**
 * Bus de eventos en-proceso: implementa el puerto `EventPublisher` y despacha
 * cada evento a los handlers suscritos por nombre. Es lo que enciende las
 * reacciones de la demo (venta.emitida → emitir DTE, descontar stock, notificar).
 *
 * Desde Track F6 hay DOS caminos de despacho, a propósito:
 * - `publish()` — el camino RÁPIDO (best-effort): lo llaman los casos de uso
 *   justo después de `guardar()`, para que la demo reaccione al instante (el
 *   DTE se emite "ya"). Una reacción que falla se loguea pero NO tumba la
 *   acción principal ni se reintenta acá.
 * - `publishStrict()` — el camino del OUTBOX (`ProcesarOutboxPendienteUseCase`,
 *   ver `shared/infrastructure/outbox/`): SÍ deja que la excepción de un
 *   handler se propague, para que el poller sepa que falló y NO marque el
 *   evento como publicado — así se reintenta en la corrida siguiente. Es la
 *   respuesta real a la deuda técnica de "fallos silenciosos": el evento ya
 *   no depende de que el camino rápido tenga éxito, porque el outbox lo
 *   redespacha hasta que un handler no lance.
 *
 * Los handlers deben ser IDEMPOTENTES: con los dos caminos activos,
 * un mismo evento puede procesarse más de una vez (rápido + outbox, o el
 * outbox reintentando tras un fallo parcial) — ver `dte-veredicto.handler.ts`
 * y `comprobante-emitido.handler.ts` para cómo se blindan.
 */
@Injectable()
export class DomainEventBus implements EventPublisher {
  private readonly handlers = new Map<string, DomainEventHandler[]>();

  subscribe(eventName: string, handler: DomainEventHandler): void {
    const lista = this.handlers.get(eventName) ?? [];
    lista.push(handler);
    this.handlers.set(eventName, lista);
  }

  async publish(events: ReadonlyArray<DomainEvent>): Promise<void> {
    for (const event of events) {
      for (const handler of this.handlers.get(event.eventName) ?? []) {
        try {
          await handler(event);
        } catch (err) {
          // El resumen y no el error entero, que puede traer la consulta con sus parámetros.
          console.error(`[event-bus] handler de "${event.eventName}" falló:`, resumenDelError(err));
        }
      }
    }
  }

  /**
   * Camino del outbox: deja que el error de un handler se propague (ver
   * docstring de la clase).
   *
   * LIMITACIÓN CONOCIDA, a propósito y pendiente de diseño: la marca de
   * "terminado" del poller es UNA por evento, no una por handler. Si de cuatro
   * reacciones la tercera lanza, el evento entero queda sin publicar y el
   * reintento vuelve a correr también a las que ya habían salido bien. Hoy eso
   * no duplica nada porque cada handler es idempotente POR SU CUENTA (el
   * fiscal sale temprano con `buscarPorOrigen`, el stock choca con
   * `UQ_inventario_movimientos_tenant_referencia`, la cuenta corriente chequea
   * la referencia bajo FOR UPDATE) — pero esa idempotencia es artesanal: cada
   * handler NUEVO que se suscriba acá tiene que llegar con la suya, porque va
   * a recibir el mismo evento más de una vez. El arreglo de fondo es una fila
   * de entrega por (evento, handler), que además dejaría que el tope de
   * intentos apunte al handler culpable y no al evento entero; se decidió NO
   * hacerlo todavía para no rediseñar la tabla del outbox en caliente.
   */
  async publishStrict(event: DomainEvent): Promise<void> {
    for (const handler of this.handlers.get(event.eventName) ?? []) {
      await handler(event);
    }
  }
}
