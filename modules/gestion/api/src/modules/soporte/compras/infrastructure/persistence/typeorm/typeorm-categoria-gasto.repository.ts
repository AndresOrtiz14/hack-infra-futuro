import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CategoriaGastoRepository } from '../../../domain/repositories/categoria-gasto.repository';
import { CategoriaGasto } from '../../../domain/entities/categoria-gasto.entity';
import { CategoriaGastoTypeormEntity } from './categoria-gasto.orm-entity';

@Injectable()
export class CategoriaGastoTypeormRepository implements CategoriaGastoRepository {
  constructor(
    @InjectRepository(CategoriaGastoTypeormEntity)
    private readonly repo: Repository<CategoriaGastoTypeormEntity>
  ) {}

  async guardar(categoria: CategoriaGasto): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const entity = this.repo.create({
      id: categoria.id.toString(),
      tenantId,
      nombre: categoria.nombre,
      activa: categoria.activa,
    });
    await this.repo.save(entity);
  }

  async buscarPorId(id: UniqueEntityId): Promise<CategoriaGasto | null> {
    const tenantId = TenantContext.currentTenantId();
    const entity = await this.repo.findOne({ where: { id: id.toString(), tenantId } });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async listarActivas(): Promise<CategoriaGasto[]> {
    const tenantId = TenantContext.currentTenantId();
    const entities = await this.repo.find({ where: { tenantId, activa: true } });
    return entities.map(e => this.mapToDomain(e));
  }

  async existeNombre(nombre: string): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const count = await this.repo.count({ where: { tenantId, nombre } });
    return count > 0;
  }

  private mapToDomain(entity: CategoriaGastoTypeormEntity): CategoriaGasto {
    return CategoriaGasto.desdePersistencia({
      nombre: entity.nombre,
      activa: entity.activa,
    }, UniqueEntityId.desde(entity.id));
  }
}
