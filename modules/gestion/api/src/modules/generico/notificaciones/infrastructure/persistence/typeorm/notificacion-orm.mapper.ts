import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Notificacion, NotificacionProps } from '../../../domain/entities/notificacion.entity';
import { TipoNotificacion } from '../../../domain/value-objects/tipo-notificacion.vo';
import { NotificacionOrmEntity } from './notificacion.orm-entity';

export function notificacionAOrm(notificacion: Notificacion, tenantId: string): NotificacionOrmEntity {
  const fila = new NotificacionOrmEntity();
  fila.id = notificacion.id.toString();
  fila.tenantId = tenantId;
  fila.tipo = notificacion.tipo.codigo;
  fila.titulo = notificacion.titulo;
  fila.mensaje = notificacion.mensaje;
  fila.datosContexto = notificacion.datosContexto;
  fila.canal = notificacion.canal;
  fila.destinatarioId = notificacion.destinatarioId ? notificacion.destinatarioId.toString() : null;
  fila.referenciaId = notificacion.referenciaId;
  fila.leida = notificacion.leida;
  fila.soloAdministradores = notificacion.soloAdministradores;
  fila.sucursalId = notificacion.sucursalId;
  fila.occurredOn = notificacion.occurredOn;
  return fila;
}

export function notificacionDesdeOrm(fila: NotificacionOrmEntity): Notificacion {
  const props: NotificacionProps = {
    tenantId: UniqueEntityId.desde(fila.tenantId),
    tipo: TipoNotificacion.desdeCodigo(fila.tipo),
    titulo: fila.titulo,
    mensaje: fila.mensaje,
    datosContexto: fila.datosContexto,
    canal: fila.canal,
    destinatarioId: fila.destinatarioId ? UniqueEntityId.desde(fila.destinatarioId) : null,
    referenciaId: fila.referenciaId,
    leida: fila.leida,
    soloAdministradores: fila.soloAdministradores ?? false,
    sucursalId: fila.sucursalId ?? null,
    occurredOn: fila.occurredOn,
  };
  return Notificacion.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}
