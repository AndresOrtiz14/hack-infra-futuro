import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';
import { RegistrarAccionAuditoriaUseCase } from '../../application/auditoria/registrar-accion-auditoria.use-case';
import { EventoLeido, TRADUCCION_DE_EVENTOS } from './traduccion-de-eventos';

/**
 * La identidad determinística de un evento: el mismo hecho da siempre la misma
 * clave, llegue como clase viva (fecha `Date`) o como JSON del buzón (fecha en
 * texto). Normalizar la fecha a ISO es lo que hace que los dos caminos choquen
 * contra el índice único en vez de anotar dos filas.
 */
export function claveUnicaDelEvento(evento: Pick<EventoLeido, 'eventName' | 'aggregateId' | 'occurredOn'>): string {
  return `${evento.eventName}:${evento.aggregateId}:${new Date(evento.occurredOn).toISOString()}`;
}

/**
 * ANOTA EN LA BITÁCORA LOS EVENTOS DE DOMINIO QUE IMPORTAN (anular una venta,
 * cambiar un precio, cerrar la caja), según `TRADUCCION_DE_EVENTOS`.
 *
 * Escucha por nombre y no importa ninguna clase de otro módulo: identidad no
 * puede depender de ventas ni de fiscal.
 *
 * CADA EVENTO LLEGA DOS VECES: por el camino rápido (dentro de la request) y
 * por el buzón (después, sin request). La segunda vez choca contra la clave
 * única y no escribe nada. Quién fue: en el camino rápido, la persona de la
 * sesión; por el buzón, el `actorId` que `encolarEnOutbox` dejó en el payload.
 * El local sale del contexto en los dos casos (el poller lo reabre desde la
 * columna de la fila).
 *
 * SI ESCRIBIR FALLA, NO LANZA (decisión del 18-10): un error acá haría que el
 * buzón reintentara el evento entero, con todas sus reacciones, por algo que
 * no cambia plata ni stock. Queda el error en el log, que es la alarma.
 */
@Injectable()
export class AuditarEventosHandler implements OnModuleInit {
  private readonly logger = new Logger('Bitácora');

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrar: RegistrarAccionAuditoriaUseCase,
  ) {}

  onModuleInit(): void {
    for (const nombre of Object.keys(TRADUCCION_DE_EVENTOS)) {
      this.bus.subscribe(nombre, (evento) => this.anotar(evento));
    }
  }

  async anotar(evento: DomainEvent): Promise<void> {
    const e = evento as unknown as EventoLeido;
    const traduccion = TRADUCCION_DE_EVENTOS[e.eventName];
    if (!traduccion) return;
    try {
      if (traduccion.si && !traduccion.si(e)) return;
      const entidad = typeof traduccion.entidad === 'function' ? traduccion.entidad(e) : traduccion.entidad;
      const que = typeof traduccion.que === 'function' ? traduccion.que(e) : traduccion.que;
      await this.registrar.execute({
        accion: traduccion.accion,
        entidad,
        que,
        origen: 'evento',
        objetoId: traduccion.objetoId ? traduccion.objetoId(e) : e.aggregateId,
        usuarioId: traduccion.actor ? null : (e.actorId ?? UsuarioContext.actual()),
        usuarioNombre: traduccion.actor ?? null,
        sucursalId: SucursalContext.filtro(),
        detalle: traduccion.detalle(e),
        datos: traduccion.datos ? traduccion.datos(e) : null,
        claveUnica: claveUnicaDelEvento(e),
        occurredOn: new Date(e.occurredOn),
      });
    } catch (err) {
      this.logger.error(`No se pudo anotar "${e.eventName}" de ${e.aggregateId} en la bitácora: ${resumenDelError(err)}`);
    }
  }
}
