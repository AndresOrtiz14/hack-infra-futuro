import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Receta } from '../../../domain/entities/receta.entity';
import { RecetaRepository } from '../../../domain/repositories/receta.repository';
import { InsumoDeRecetaOrmEntity, RecetaOrmEntity } from './recetas.orm-entities';
/**
 * La receta de cada plato.
 *
 * NO lleva sucursal: la receta de un lomo es la misma en los dos locales. Lo
 * que sí es por local es el STOCK que descuenta, y de eso se ocupa el
 * inventario.
 */
@Injectable()
export class TypeOrmRecetaRepository implements RecetaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(receta: Receta): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      // Se borra la receta anterior del plato en vez de actualizarla: un plato
      // tiene UNA receta, y dejar dos filas sería tener dos verdades sobre qué
      // se descuenta.
      await manager.delete(RecetaOrmEntity, { tenantId, platoId: receta.platoId.toString() });

      const fila = new RecetaOrmEntity();
      fila.id = receta.id.toString();
      fila.tenantId = tenantId;
      fila.platoId = receta.platoId.toString();
      await manager.save(RecetaOrmEntity, fila);

      await manager.insert(
        InsumoDeRecetaOrmEntity,
        receta.insumos.map((i) => ({
          id: UniqueEntityId.crear().toString(),
          recetaId: fila.id,
          insumoId: i.insumoId.toString(),
          cantidad: String(i.cantidad),
          unidad: i.unidad,
        })),
      );
    });
  }

  async buscarPorPlato(platoId: UniqueEntityId): Promise<Receta | null> {
    const fila = await this.dataSource.manager.findOne(RecetaOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId(), platoId: platoId.toString() },
    });
    if (fila === null) return null;
    const insumos = await this.dataSource.manager.find(InsumoDeRecetaOrmEntity, {
      where: { recetaId: fila.id },
    });
    return Receta.desdePersistencia(
      {
        platoId: UniqueEntityId.desde(fila.platoId),
        insumos: insumos.map((i) => ({
          insumoId: UniqueEntityId.desde(i.insumoId),
          // `numeric` vuelve como string: sin el Number, multiplicar por la
          // cantidad de platos concatenaría en vez de multiplicar.
          cantidad: Number(i.cantidad),
          unidad: i.unidad ?? null,
        })),
      },
      UniqueEntityId.desde(fila.id),
    );
  }

  async eliminarDePlato(platoId: UniqueEntityId): Promise<void> {
    await this.dataSource.manager.delete(RecetaOrmEntity, {
      tenantId: TenantContext.currentTenantId(),
      platoId: platoId.toString(),
    });
  }
  async listarPlatosConReceta(): Promise<UniqueEntityId[]> {
    const filas = await this.dataSource.manager.find(RecetaOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId() },
      select: { platoId: true },
    });
    return filas.map((f) => UniqueEntityId.desde(f.platoId));
  }

  async listarInsumosUsados(): Promise<UniqueEntityId[]> {
    const filas = await this.dataSource.query<Array<{ insumo_id: string }>>(
      `SELECT DISTINCT i.insumo_id
         FROM recetas_insumos i
         JOIN recetas r ON r.id = i.receta_id
        WHERE r.tenant_id = $1`,
      [TenantContext.currentTenantId()],
    );
    return filas.map((f) => UniqueEntityId.desde(f.insumo_id));
  }

  async platosQueUsan(insumoIds: UniqueEntityId[]): Promise<UniqueEntityId[]> {
    if (insumoIds.length === 0) return [];
    const filas = await this.dataSource.query<Array<{ plato_id: string }>>(
      `SELECT DISTINCT r.plato_id
         FROM recetas r
         JOIN recetas_insumos i ON i.receta_id = r.id
        WHERE r.tenant_id = $1 AND i.insumo_id = ANY($2::uuid[])`,
      [TenantContext.currentTenantId(), insumoIds.map((id) => id.toString())],
    );
    return filas.map((f) => UniqueEntityId.desde(f.plato_id));
  }
}
