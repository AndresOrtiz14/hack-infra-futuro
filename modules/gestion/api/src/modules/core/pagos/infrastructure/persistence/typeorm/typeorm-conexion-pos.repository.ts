import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, Not } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { ConexionPos } from '../../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../../domain/value-objects/proveedor-pos.vo';
import {
  ConexionDeUnNegocio,
  ConexionPosRepository,
} from '../../../domain/repositories/conexion-pos.repository';
import { ConexionModificadaEnParaleloException } from '../../../pagos.exceptions';
import { ConexionPosOrmEntity } from './conexion-pos.orm-entity';
import { conexionAOrm, conexionDesdeOrm } from './conexion-pos.mapper';

/**
 * Adapter TypeORM de `ConexionPosRepository`.
 *
 * `guardar` es un INSERT o un UPDATE condicional por versión (`WHERE version =
 * la leída`): si otra request la cambió en el medio, afecta cero filas y se
 * lanza `ConexionModificadaEnParaleloException` en vez de pisarla. Es el mismo
 * patrón que el cierre de caja y la comanda del salón.
 */
@Injectable()
export class TypeOrmConexionPosRepository implements ConexionPosRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(conexion: ConexionPos): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const fila = conexionAOrm(conexion, tenantId);
    fila.version = conexion.version + 1;

    await this.dataSource.transaction(async (manager) => {
      if (conexion.version === 0) {
        const insertada = await manager
          .createQueryBuilder()
          .insert()
          .into(ConexionPosOrmEntity)
          .values(fila)
          .orIgnore()
          .returning(['id'])
          .execute();
        if (((insertada.raw as unknown[] | undefined) ?? []).length === 0) {
          throw new ConexionModificadaEnParaleloException();
        }
      } else {
        // El id y el negocio no se reescriben: son la llave de la fila.
        const cambios: Partial<ConexionPosOrmEntity> = { ...fila };
        delete cambios.id;
        delete cambios.tenantId;
        const resultado = await manager.update(
          ConexionPosOrmEntity,
          { id: fila.id, tenantId, version: conexion.version },
          cambios,
        );
        if ((resultado.affected ?? 0) === 0) {
          throw new ConexionModificadaEnParaleloException();
        }
      }
      await encolarEnOutbox(manager, tenantId, conexion.id.toString(), conexion.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<ConexionPos | null> {
    const fila = await this.dataSource.manager.findOne(ConexionPosOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    return fila !== null ? conexionDesdeOrm(fila) : null;
  }

  async listarVigentes(): Promise<ConexionPos[]> {
    const filas = await this.dataSource.manager.find(ConexionPosOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId(), estado: Not('desconectada') },
      order: { creadaEl: 'DESC' },
    });
    return filas.map(conexionDesdeOrm);
  }

  async buscarPorCuentaDelProveedor(proveedor: ProveedorPos, cuentaProveedorId: string): Promise<ConexionPos | null> {
    const fila = await this.dataSource.manager.findOne(ConexionPosOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId(), proveedor: proveedor.clave, cuentaProveedorId },
      order: { creadaEl: 'DESC' },
    });
    return fila !== null ? conexionDesdeOrm(fila) : null;
  }

  async buscarConectadasEnTodosLosNegociosPorCuenta(
    proveedor: ProveedorPos,
    cuentaProveedorId: string,
  ): Promise<ConexionDeUnNegocio[]> {
    const filas = await this.dataSource.manager.find(ConexionPosOrmEntity, {
      where: { proveedor: proveedor.clave, cuentaProveedorId, estado: 'conectada' },
    });
    return filas.map((fila) => ({ negocioId: fila.tenantId, conexion: conexionDesdeOrm(fila) }));
  }

  async listarPorVencerEnTodosLosNegocios(hasta: Date): Promise<ConexionDeUnNegocio[]> {
    const filas = await this.dataSource.manager.find(ConexionPosOrmEntity, {
      where: { estado: 'conectada', tipoCredencial: 'oauth', tokenVenceEl: LessThanOrEqual(hasta) },
      order: { tokenVenceEl: 'ASC' },
    });
    return filas.map((fila) => ({ negocioId: fila.tenantId, conexion: conexionDesdeOrm(fila) }));
  }
}
