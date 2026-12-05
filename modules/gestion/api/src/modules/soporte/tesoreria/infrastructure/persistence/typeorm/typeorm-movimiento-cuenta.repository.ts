import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, MoreThanOrEqual } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { MovimientoCuentaRepository } from '../../../domain/repositories/movimiento-cuenta.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoCuentaOrmEntity } from './movimiento-cuenta.orm-entity';
import { movimientoCuentaAOrm, movimientoCuentaDesdeOrm } from './tesoreria-orm.mapper';

/**
 * Adapter TypeORM de `MovimientoCuentaRepository`, de SOLO LECTURA. La
 * escritura del testigo la hace `TypeOrmCuentaRepository.aplicarMovimientoAtomico`
 * dentro de la misma transacción que el saldo (ver `movimientos-caja.store.ts`).
 */
@Injectable()
export class TypeOrmMovimientoCuentaRepository implements MovimientoCuentaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listarPorCuenta(cuentaId: UniqueEntityId, opciones?: { desde?: Date }): Promise<MovimientoCuenta[]> {
    const tenantId = TenantContext.currentTenantId();
    const desde = opciones?.desde;
    const filas = await this.dataSource.manager.find(MovimientoCuentaOrmEntity, {
      where: { tenantId, cuentaId: cuentaId.toString(), ...(desde === undefined ? {} : { fecha: MoreThanOrEqual(desde) }) },
      order: { fecha: 'DESC' },
    });
    return filas.map(movimientoCuentaDesdeOrm);
  }

  async existeConReferencia(referenciaId: string): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(MovimientoCuentaOrmEntity, {
      where: { tenantId, referenciaId },
    });
    return fila !== null;
  }

  async buscarPorReferencia(referenciaId: string): Promise<MovimientoCuenta | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(MovimientoCuentaOrmEntity, {
      where: { tenantId, referenciaId },
    });
    return fila ? movimientoCuentaDesdeOrm(fila) : null;
  }
}
