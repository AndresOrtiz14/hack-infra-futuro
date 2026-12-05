import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { LectorDeAvisos, Notificacion } from '../../../domain/entities/notificacion.entity';
import { AvisoAcumulado, NotificacionRepository } from '../../../domain/repositories/notificacion.repository';
import { NotificacionOrmEntity } from './notificacion.orm-entity';
import { notificacionAOrm, notificacionDesdeOrm } from './notificacion-orm.mapper';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';

/**
 * Adapter TypeORM de `NotificacionRepository`. Las CONSULTAS se acotan al
 * tenant activo (`TenantContext.currentTenantId()`), igual que
 * `TypeOrmCafRepository` en fiscal — son lecturas de la sesión.
 *
 * Las ESCRITURAS, en cambio, estampan el tenant DEL AGREGADO (auditoría 24-08):
 * el agregado `Notificacion` ya trae su `tenantId`, y este repo lo ignoraba y
 * tomaba el del contexto. Un proceso de fondo que corriera sin scope (el cron
 * de vencer trials, antes de su arreglo) escribía el aviso bajo `__default__`:
 * el aviso existía, pero en un negocio fantasma donde nadie lo veía. Un
 * repositorio que ignora el dato que le pasan es una trampa para el próximo
 * proceso de fondo que se escriba.
 */
@Injectable()
export class TypeOrmNotificacionRepository implements NotificacionRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(notificacion: Notificacion): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(NotificacionOrmEntity, notificacionAOrm(notificacion, tenantId));
      await encolarEnOutbox(manager, tenantId, notificacion.id.toString(), notificacion.domainEvents);
    });
  }

  async crearSiNoExiste(notificacion: Notificacion): Promise<boolean> {
    const fila = notificacionAOrm(notificacion, notificacion.tenantId.toString());
    // INSERT ... ON CONFLICT DO NOTHING contra el índice único parcial
    // `UQ_notificaciones_aviso_por_dia` (migración 1785430000000): el mismo
    // aviso —tenant, tipo, referencia y día UTC— entra UNA vez aunque dos
    // procesos lo intenten en el mismo instante. Va en SQL crudo porque el
    // arbiter es un índice de expresión parcial y el `orIgnore()` de TypeORM
    // no sabe apuntarle (tragaría también el conflicto de PK, que acá sería
    // un bug real y tiene que sonar).
    //
    // La expresión del día tiene que ser TEXTUALMENTE la del índice
    // (`timezone('UTC', occurred_on)::date`) para que Postgres lo infiera.
    //
    // Y EL DÍA QUE CUENTA ES EL DE CHILE (29-11-2026, #160). El índice corta el
    // día a medianoche UTC, que en Chile son las 21:00 (o las 20:00 en
    // invierno): el aviso de stock bajo de las 19:00 y el mismo a las 22:00
    // salían dos veces la misma tarde. El `NOT EXISTS` mira el día en
    // America/Santiago, en la misma sentencia; el índice sigue siendo el que
    // ataja a dos procesos en el mismo instante. Así no hace falta un índice
    // único nuevo sobre los avisos que ya están guardados.
    //
    // Los parámetros van con su tipo porque un `INSERT ... SELECT` no los
    // deduce de la columna, como sí hace `VALUES`.
    const insertadas: Array<{ id: string }> = await this.dataSource.query(
      `INSERT INTO notificaciones_notificaciones
         (id, tenant_id, tipo, titulo, mensaje, datos_contexto, canal, destinatario_id, referencia_id, leida, occurred_on,
          solo_administradores, sucursal_id)
       SELECT $1::uuid, $2::uuid, $3::varchar, $4::varchar, $5::text, $6::jsonb, $7::varchar, $8::uuid, $9::varchar,
              $10::boolean, $11::timestamptz, $12::boolean, $13::uuid
        WHERE $9::varchar IS NULL
           OR NOT EXISTS (
                SELECT 1 FROM notificaciones_notificaciones n
                 WHERE n.tenant_id = $2::uuid
                   AND n.tipo = $3::varchar
                   AND n.referencia_id = $9::varchar
                   AND timezone('America/Santiago', n.occurred_on)::date = timezone('America/Santiago', $11::timestamptz)::date
              )
       ON CONFLICT (tenant_id, tipo, referencia_id, (timezone('UTC', occurred_on)::date))
         WHERE referencia_id IS NOT NULL
       DO NOTHING
       RETURNING id`,
      [
        fila.id,
        fila.tenantId,
        fila.tipo,
        fila.titulo,
        fila.mensaje,
        fila.datosContexto === null ? null : JSON.stringify(fila.datosContexto),
        fila.canal,
        fila.destinatarioId,
        fila.referenciaId,
        fila.leida,
        fila.occurredOn,
        fila.soloAdministradores,
        fila.sucursalId,
      ],
    );
    return insertadas.length > 0;
  }

  async buscarPorId(id: UniqueEntityId): Promise<Notificacion | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(NotificacionOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila ? notificacionDesdeOrm(fila) : null;
  }

  async noLeidasPara(quien: UniqueEntityId | LectorDeAvisos): Promise<Notificacion[]> {
    const filas = await this.consultaDeNoLeidas(comoLector(quien)).getMany();
    return filas.map(notificacionDesdeOrm);
  }

  async paginaDeNoLeidasPara(
    lector: LectorDeAvisos,
    pagina: { limite: number; saltar: number },
  ): Promise<{ avisos: Notificacion[]; total: number }> {
    // El id desempata a las del mismo instante: sin él, dos páginas seguidas
    // podían repetir una y saltarse otra.
    const [filas, total] = await this.consultaDeNoLeidas(lector)
      .addOrderBy('n.id', 'DESC')
      .offset(pagina.saltar)
      .limit(pagina.limite)
      .getManyAndCount();
    return { avisos: filas.map(notificacionDesdeOrm), total };
  }

  /** Las no leídas por esta persona y visibles para ella, de la más nueva a la más vieja. */
  private consultaDeNoLeidas(lector: LectorDeAvisos) {
    const tenantId = TenantContext.currentTenantId();
    const consulta = this.dataSource
      .createQueryBuilder(NotificacionOrmEntity, 'n')
      .where('n.tenant_id = :tenantId', { tenantId })
      .andWhere('n.leida = false')
      .andWhere('(n.destinatario_id IS NULL OR n.destinatario_id = :usuarioId)', {
        usuarioId: lector.usuarioId.toString(),
      })
      // Leída por ESTA persona: la del cajero no le borra el aviso al dueño.
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM notificaciones_lecturas l WHERE l.notificacion_id = n.id AND l.usuario_id = :usuarioId)',
      );
    if (!lector.esAdmin) {
      consulta.andWhere('n.solo_administradores = false');
    }
    if (lector.sucursalId !== null) {
      consulta.andWhere('(n.sucursal_id IS NULL OR n.sucursal_id = :sucursalId)', { sucursalId: lector.sucursalId });
    }
    return consulta.orderBy('n.occurred_on', 'DESC');
  }

  async marcarTodasLeidasPara(quien: UniqueEntityId | LectorDeAvisos): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const lector = comoLector(quien);
    const visibles = await this.noLeidasPara(lector);
    if (visibles.length === 0) return;
    await this.dataSource.query(
      `INSERT INTO notificaciones_lecturas (notificacion_id, usuario_id, tenant_id)
       SELECT unnest($1::uuid[]), $2, $3
       ON CONFLICT DO NOTHING`,
      [visibles.map((n) => n.id.toString()), lector.usuarioId.toString(), tenantId],
    );
  }

  async marcarLeidaPor(notificacion: Notificacion, usuarioId: UniqueEntityId): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO notificaciones_lecturas (notificacion_id, usuario_id, tenant_id)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [notificacion.id.toString(), usuarioId.toString(), notificacion.tenantId.toString()],
    );
  }

  /**
   * El aseo diario, en todos los negocios a la vez (lo corre un cron, sin
   * negocio en el contexto). Las lecturas se van solas por la llave foránea.
   *
   * SE BORRA SOLO LO QUE YA LEYERON TODOS LOS QUE LO VEN, y hace más de un mes
   * (re-auditoría del 19-10). Antes bastaba con que lo leyera UNO: el cajero
   * leía "caja sin cerrar" y a los 30 días el aviso desaparecía también de la
   * campana del dueño, que nunca lo vio. "Todos los que lo ven" son las
   * personas activas del negocio a las que les aparece, con la misma regla de
   * `Notificacion.esVisiblePara`: su destinatario si tiene uno, solo los
   * administradores si es de administración, y del local si es de un local.
   *
   * La marca vieja `leida` (de antes de que cada uno leyera lo suyo) sigue
   * valiendo para todos: ahí no hay cómo saber quién lo leyó.
   */
  async caducarLeidasAntesDe(fecha: Date): Promise<number> {
    // En Postgres, `query` de un DELETE devuelve [filas, cuántas].
    const resultado: [unknown[], number] = await this.dataSource.query(
      `DELETE FROM notificaciones_notificaciones n
        WHERE n.occurred_on < $1
          AND (
            n.leida = true
            OR (
              EXISTS (SELECT 1 FROM notificaciones_lecturas l WHERE l.notificacion_id = n.id)
              AND NOT EXISTS (SELECT 1 FROM notificaciones_lecturas l WHERE l.notificacion_id = n.id AND l.leida_en >= $1)
              AND NOT EXISTS (
                SELECT 1 FROM identidad_usuarios u
                 WHERE u.tenant_id = n.tenant_id
                   AND u.activo = true
                   AND (n.destinatario_id IS NULL OR u.id = n.destinatario_id)
                   AND (n.solo_administradores = false OR u.es_admin = true)
                   AND (n.sucursal_id IS NULL OR u.sucursal_id IS NULL OR u.sucursal_id = n.sucursal_id)
                   AND NOT EXISTS (
                     SELECT 1 FROM notificaciones_lecturas l WHERE l.notificacion_id = n.id AND l.usuario_id = u.id
                   )
              )
            )
          )`,
      [fecha],
    );
    return Array.isArray(resultado) && typeof resultado[1] === 'number' ? resultado[1] : 0;
  }

  async existeReciente(tipo: string, referenciaId: string, ventanaMinutos: number): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const desde = new Date(Date.now() - ventanaMinutos * 60_000);
    const fila = await this.dataSource
      .createQueryBuilder(NotificacionOrmEntity, 'n')
      .where('n.tenant_id = :tenantId', { tenantId })
      .andWhere('n.tipo = :tipo', { tipo })
      .andWhere('n.referencia_id = :referenciaId', { referenciaId })
      .andWhere('n.occurred_on >= :desde', { desde })
      .getOne();
    return fila !== null;
  }

  async acumular(
    tipo: string,
    referenciaId: string,
    cambiar: (datosContexto: unknown) => AvisoAcumulado | null,
  ): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      const filas: Array<{ id: string; datos_contexto: unknown }> = await manager.query(
        `SELECT id, datos_contexto FROM notificaciones_notificaciones
          WHERE tenant_id = $1 AND tipo = $2 AND referencia_id = $3
          ORDER BY occurred_on DESC
          LIMIT 1
          FOR UPDATE`,
        [tenantId, tipo, referenciaId],
      );
      if (filas.length === 0) return false;
      const nuevo = cambiar(filas[0].datos_contexto);
      if (nuevo !== null) {
        await manager.query(
          `UPDATE notificaciones_notificaciones SET titulo = $2, mensaje = $3, datos_contexto = $4 WHERE id = $1`,
          [filas[0].id, nuevo.titulo, nuevo.mensaje, JSON.stringify(nuevo.datosContexto)],
        );
      }
      return true;
    });
  }
}

/** Con solo el id se mira como el administrador en todos los locales (ver `Notificacion.esVisiblePara`). */
function comoLector(quien: UniqueEntityId | LectorDeAvisos): LectorDeAvisos {
  return quien instanceof UniqueEntityId ? { usuarioId: quien, esAdmin: true, sucursalId: null } : quien;
}
