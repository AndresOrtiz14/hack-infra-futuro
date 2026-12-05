import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

/** Forma real publicada por ventas: ver `venta-de-la-caja-bajo-la-lista.event.ts`. */
interface VentaBajoLaListaEvent extends DomainEvent {
  folio: number;
  dispositivoId: string;
  tope: number;
  /** Traía una autorización que no alcanzaba (hallazgo R3.2). Falta en los eventos de antes. */
  conAutorizacion?: boolean;
  renglones: Array<{ descripcion: string; cantidad: number; porcentaje: number; precioDeLista: number | null }>;
  /** Quién la subió, cuando el evento llega por el buzón (lo pone `encolarEnOutbox`). */
  actorId?: string | null;
}

const ZONA = 'America/Santiago';
const porcentaje = (n: number) => `${n.toLocaleString('es-CL')}%`;

/** "Queso mantecoso, 99% bajo la lista": los primeros tres y cuántos más. */
export function textoDeLosRenglones(renglones: VentaBajoLaListaEvent['renglones']): string {
  const lista = (renglones ?? []).slice(0, 3).map((r) => `${r.descripcion}, ${porcentaje(r.porcentaje)} bajo la lista`);
  const mas = (renglones ?? []).length > lista.length ? ` y ${renglones.length - lista.length} más` : '';
  return `${lista.join('; ')}${mas}`;
}

/**
 * El título y el mensaje del aviso. `subidaPor` es el nombre de quien subió la
 * venta desde la caja, o `null` si no se sabe.
 *
 * QUIEN LA SUBIÓ NO ES SIEMPRE QUIEN LA COBRÓ (hallazgo R3.3 del ciclo fiscal,
 * 02-12-2026). La caja vende sin internet y sube después con la sesión que
 * esté abierta en ese momento, que puede ser la del cajero del turno
 * siguiente. El aviso decía "mira en la bitácora quién la cobró", y la
 * bitácora anota a quien la subió: culpaba al que no era. Ahora dice a qué
 * hora la vendió la caja y quién la subió, sin decir que la cobró.
 */
export function textoDelAviso(
  evento: Pick<VentaBajoLaListaEvent, 'folio' | 'tope' | 'conAutorizacion' | 'renglones' | 'occurredOn'>,
  subidaPor: string | null,
): { titulo: string; mensaje: string } {
  const vendida = new Date(evento.occurredOn);
  const dia = vendida.toLocaleDateString('es-CL', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' });
  const hora = vendida.toLocaleTimeString('es-CL', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false });
  const quien = subidaPor !== null && subidaPor.trim() !== '' ? `fue subida por ${subidaPor.trim()}` : 'se subió después';
  return {
    titulo: `La boleta N° ${evento.folio} de la caja se cobró bajo el precio de lista`,
    mensaje:
      `${textoDeLosRenglones(evento.renglones)}. El tope del descuento es ${porcentaje(evento.tope)} ` +
      // Lo que un administrador autorizó ya no llega aquí (hallazgo R3.2).
      (evento.conAutorizacion === true ? 'y la autorización que traía no alcanzaba. ' : 'y nadie lo autorizó. ') +
      `La caja la vendió sin internet el ${dia} a las ${hora} y ${quien}, que no siempre es quien la cobró. ` +
      'Como ya estaba impresa, quedó emitida; pregunta quién atendía esa caja a esa hora.',
  };
}

/**
 * LA CAJA SUBIÓ UNA BOLETA YA IMPRESA BAJO LA LISTA, MÁS ALLÁ DEL TOPE
 * (hallazgo R2.4 del ciclo fiscal, 02-12-2026): aviso al que administra. No
 * frena nada: la boleta tiene folio y está en manos del cliente. Es para que
 * el dueño pregunte qué pasó.
 *
 * Uno por venta: la referencia es la venta, y el reintento de la subida choca
 * contra el índice único de la campana.
 */
@Injectable()
export class OnVentaBajoLaListaHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly usuarios: UsuarioRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('venta.caja-bajo-la-lista', (evento) => this.manejar(evento as VentaBajoLaListaEvent));
  }

  async manejar(evento: VentaBajoLaListaEvent): Promise<void> {
    const { titulo, mensaje } = textoDelAviso(evento, await this.subidaPor(evento));
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'venta_bajo_la_lista',
      titulo,
      mensaje,
      datosContexto: {
        ventaId: evento.aggregateId,
        folio: evento.folio,
        dispositivoId: evento.dispositivoId,
        tope: evento.tope,
        renglones: evento.renglones,
      },
      referenciaId: `venta-bajo-la-lista:${evento.aggregateId}`,
      soloAdministradores: true,
    });
  }

  /** El nombre de quien subió la venta: la sesión, o el `actorId` del buzón. Si no se sabe, `null`. */
  private async subidaPor(evento: VentaBajoLaListaEvent): Promise<string | null> {
    const id = evento.actorId ?? UsuarioContext.actual();
    if (id === null || id === undefined || uuidCanonico(id) === null) return null;
    try {
      const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(id));
      if (usuario === null) return null;
      return usuario.nombre.trim() !== '' ? usuario.nombre : usuario.username.valor;
    } catch {
      return null;
    }
  }
}
