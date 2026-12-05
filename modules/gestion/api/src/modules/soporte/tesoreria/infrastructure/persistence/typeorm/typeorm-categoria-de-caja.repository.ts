import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CategoriaDeCaja } from '../../../domain/entities/categoria-de-caja.entity';
import { CategoriaDeCajaRepository } from '../../../domain/repositories/categoria-de-caja.repository';
import { CategoriaDeCajaOrmEntity } from './categoria-de-caja.orm-entity';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import { categoriaDeCajaAOrm, categoriaDeCajaDesdeOrm } from './tesoreria-orm.mapper';

/** Adapter TypeORM de `CategoriaDeCajaRepository`. */
@Injectable()
export class TypeOrmCategoriaDeCajaRepository implements CategoriaDeCajaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(categoria: CategoriaDeCaja): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.manager.save(CategoriaDeCajaOrmEntity, categoriaDeCajaAOrm(categoria, tenantId));
  }

  async buscarPorId(id: UniqueEntityId): Promise<CategoriaDeCaja | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CategoriaDeCajaOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila ? categoriaDeCajaDesdeOrm(fila) : null;
  }

  async listar(): Promise<CategoriaDeCaja[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CategoriaDeCajaOrmEntity, {
      where: { tenantId },
      // Predefinidas primero (vocabulario común arriba), después alfabético.
      order: { predefinida: 'DESC', nombre: 'ASC' },
    });
    return filas.map(categoriaDeCajaDesdeOrm);
  }

  async eliminar(id: UniqueEntityId): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // Desvincular y borrar EN LA MISMA transacción (contrato del puerto): si
    // solo se borrara la fila, las cuentas quedarían apuntando a un id muerto.
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CuentaOrmEntity,
        { tenantId, categoriaId: id.toString() },
        { categoriaId: null },
      );
      await manager.delete(CategoriaDeCajaOrmEntity, { tenantId, id: id.toString() });
    });
  }
}
