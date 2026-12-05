import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  FiltrosDeBitacora,
  RegistroAuditoriaRepository,
} from '../../../domain/repositories/registro-auditoria.repository';
import { OrigenAuditoria, RegistroAuditoria } from '../../../domain/entities/registro-auditoria.entity';
import { AccionAuditoria } from '../../../domain/value-objects/accion-auditoria.vo';
import { RegistroAuditoriaTypeOrmEntity } from './registro-auditoria.orm-entity';

@Injectable()
export class RegistroAuditoriaTypeOrmRepository implements RegistroAuditoriaRepository {
  constructor(
    @InjectRepository(RegistroAuditoriaTypeOrmEntity)
    private readonly repo: Repository<RegistroAuditoriaTypeOrmEntity>,
  ) {}

  private get tenantId(): string {
    return TenantContext.currentTenantId();
  }

  async guardar(registro: RegistroAuditoria): Promise<void> {
    // INSERT ... ON CONFLICT DO NOTHING, y no `save()`: el mismo hecho llega dos
    // veces (camino rápido y buzón) con la misma `clave_unica`, y el segundo
    // tiene que no escribir nada SIN lanzar. Leer antes de insertar no alcanza:
    // los dos caminos pueden correr a la vez, y el que gana lo decide el índice
    // único `(tenant_id, clave_unica)`, no una consulta previa.
    await this.repo
      .createQueryBuilder()
      .insert()
      .into(RegistroAuditoriaTypeOrmEntity)
      .values({
        id: registro.id.toString(),
        tenantId: this.tenantId,
        usuarioId: registro.usuarioId ? registro.usuarioId.toString() : null,
        usuarioNombre: registro.usuarioNombre,
        accion: registro.accion.clave,
        entidad: registro.entidad,
        objetoId: registro.objetoId,
        detalle: registro.detalle,
        occurredOn: registro.occurredOn,
        que: registro.que,
        sucursalId: registro.sucursalId,
        // El tipo del query builder no sabe que un jsonb acepta un objeto suelto.
        datos: registro.datos as never,
        origen: registro.origen,
        claveUnica: registro.claveUnica,
      })
      .orIgnore()
      .execute();
    // No publica eventos porque la auditoría no genera eventos, ES la consecuencia de eventos.
  }

  async listarPorObjeto(entidad: string, objetoId: string): Promise<RegistroAuditoria[]> {
    const entities = await this.repo.find({
      where: {
        entidad,
        objetoId,
        tenantId: this.tenantId,
      },
      order: { occurredOn: 'ASC', id: 'ASC' },
    });
    return entities.map((e) => this.toDomain(e));
  }

  async listar(filtros: FiltrosDeBitacora): Promise<RegistroAuditoria[]> {
    const q = this.repo
      .createQueryBuilder('a')
      .where('a.tenant_id = :tenantId', { tenantId: this.tenantId })
      .orderBy('a.occurred_on', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .limit(filtros.limite);
    if (filtros.desde) q.andWhere('a.occurred_on >= :desde', { desde: filtros.desde });
    if (filtros.hasta) q.andWhere('a.occurred_on <= :hasta', { hasta: filtros.hasta });
    if (filtros.usuarioId) q.andWhere('a.usuario_id = :usuarioId', { usuarioId: filtros.usuarioId });
    if (filtros.sucursalId) q.andWhere('a.sucursal_id = :sucursalId', { sucursalId: filtros.sucursalId });
    if (filtros.que) {
      // Con punto es una clave exacta; sin punto, el grupo entero ('caja' → 'caja.%').
      if (filtros.que.includes('.')) {
        q.andWhere('a.que = :que', { que: filtros.que });
      } else {
        q.andWhere("a.que LIKE :grupo ESCAPE '\\'", { grupo: `${escaparLike(filtros.que)}.%` });
      }
    }
    if (filtros.despuesDe) {
      // Lo que va DESPUÉS de la última fila vista en orden (fecha, id) descendente.
      q.andWhere('(a.occurred_on, a.id) < (:cursorFecha, :cursorId::uuid)', {
        cursorFecha: filtros.despuesDe.occurredOn,
        cursorId: filtros.despuesDe.id,
      });
    }
    const entities = await q.getMany();
    return entities.map((e) => this.toDomain(e));
  }

  private toDomain(entity: RegistroAuditoriaTypeOrmEntity): RegistroAuditoria {
    return RegistroAuditoria.desdePersistencia(
      {
        usuarioId: entity.usuarioId ? UniqueEntityId.desde(entity.usuarioId) : null,
        usuarioNombre: entity.usuarioNombre,
        accion: AccionAuditoria.desdeClave(entity.accion),
        entidad: entity.entidad,
        objetoId: entity.objetoId,
        detalle: entity.detalle,
        occurredOn: entity.occurredOn,
        que: entity.que,
        sucursalId: entity.sucursalId,
        datos: entity.datos,
        origen: (entity.origen as OrigenAuditoria | null) ?? null,
        claveUnica: entity.claveUnica,
      },
      UniqueEntityId.desde(entity.id),
    );
  }
}

/** Que un '%' o un '_' escrito en el filtro se busque tal cual y no como comodín. */
function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}
