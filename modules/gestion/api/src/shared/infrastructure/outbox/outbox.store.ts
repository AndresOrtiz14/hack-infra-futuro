import { EntityManager } from 'typeorm';
import { DomainEvent } from '@shared/domain/domain-event';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { OutboxEventOrmEntity } from './outbox-event.orm-entity';

/**
 * Encola eventos de dominio en el outbox, dentro de la MISMA transacción
 * (mismo `EntityManager`) que guarda el agregado que los originó. Se llama
 * desde `guardar()` de los repos TypeORM, leyendo `entidad.domainEvents`
 * (getter NO destructivo — no confundir con `pullDomainEvents()`, que sí
 * limpia la lista y es lo que sigue usando el caso de uso para el despacho
 * inmediato in-process; el outbox es el respaldo de durabilidad, no el
 * reemplazo del despacho rápido de la demo).
 */
export async function encolarEnOutbox(
  manager: EntityManager,
  tenantId: string,
  aggregateId: string,
  eventos: ReadonlyArray<DomainEvent>,
): Promise<void> {
  if (eventos.length === 0) {
    return;
  }
  // El local se lee del contexto acá, en el momento de encolar, y no en el
  // poller: cuando la cola se procesa ya no hay request que preguntar. `null`
  // es válido y significa "esto no pasó en ningún local en particular".
  const sucursalId = SucursalContext.filtro();
  // Quién lo hizo, por la misma razón: el poller corre sin persona (a propósito,
  // ver `ProcesarOutboxPendienteUseCase`), y sin esto la bitácora anotaba
  // "nadie" cada vez que el evento llegaba por el buzón y no por el camino
  // rápido. Va en el payload y no en una columna porque solo lo lee quien lo
  // necesita (`auditar-eventos.handler.ts`); el contexto del poller no cambia.
  // Sin persona (un cron, el alta de un negocio) el payload queda como antes.
  const actorId = UsuarioContext.actual();
  const filas = eventos.map((evento) => {
    const fila = new OutboxEventOrmEntity();
    fila.tenantId = tenantId;
    fila.sucursalId = sucursalId;
    fila.aggregateId = aggregateId;
    fila.eventName = evento.eventName;
    fila.occurredOn = evento.occurredOn;
    fila.payload = (actorId ? { ...evento, actorId } : evento) as unknown as Record<string, unknown>;
    fila.publishedAt = null;
    fila.attempts = 0;
    fila.lastError = null;
    return fila;
  });
  await manager.save(OutboxEventOrmEntity, filas);
}
