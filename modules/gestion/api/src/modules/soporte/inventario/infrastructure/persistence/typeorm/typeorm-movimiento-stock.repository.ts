import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { MovimientoStock } from '../../../domain/entities/movimiento-stock.entity';
import { MovimientoStockRepository } from '../../../domain/repositories/movimiento-stock.repository';
import { StockProductoOrmEntity } from './stock-producto.orm-entity';
import { MovimientoStockOrmEntity } from './movimiento-stock.orm-entity';
import { movimientoStockAOrm, movimientoStockDesdeOrm } from './inventario-orm.mapper';

/**
 * Adapter TypeORM de `MovimientoStockRepository`. En el camino normal
 * (`RegistrarEntradaStockUseCase`/`RegistrarSalidaStockUseCase`/etc.) el
 * movimiento YA quedó insertado por `TypeOrmStockRepository.guardar()` (misma
 * transacción que el saldo, ver ese archivo); esta llamada independiente que
 * hacen los casos de uso justo después es entonces un upsert idempotente por
 * `id` (mismo movimiento, mismos datos) — no duplica filas. Se mantiene como
 * implementación completa (no no-op) porque el puerto es de uso general y
 * puede invocarse solo (ej. tests, futuros casos de uso que no pasen por
 * `StockRepository`).
 */
@Injectable()
export class TypeOrmMovimientoStockRepository implements MovimientoStockRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(movimiento: MovimientoStock): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const sucursalId = SucursalContext.paraEscribir('anotar el movimiento de stock');
    // Lookup best-effort del stock dueño, solo para completar la columna de
    // lineage `stock_producto_id`. No es necesario para identificar el
    // movimiento (eso lo hace `producto_id`); si no se encuentra (ej. orden de
    // llamadas en un test que guarda el movimiento antes que el stock), se
    // guarda con `stockProductoId` null.
    const stockFila = await this.dataSource.manager.findOne(StockProductoOrmEntity, {
      where: { tenantId, sucursalId, productoId: movimiento.productoId.toString() },
    });
    await this.dataSource.manager.save(
      MovimientoStockOrmEntity,
      movimientoStockAOrm(movimiento, tenantId, stockFila?.id ?? null, sucursalId),
    );
  }

  async listarPorProducto(
    productoId: UniqueEntityId,
    pagina?: { desde: number; cuantos: number },
  ): Promise<MovimientoStock[]> {
    const tenantId = TenantContext.currentTenantId();
    // En consolidado se ve el kardex de todos los locales junto, que es lo que
    // el dueño quiere al revisar el movimiento de un producto en el negocio.
    const sucursalId = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(MovimientoStockOrmEntity, {
      where: {
        tenantId,
        productoId: productoId.toString(),
        ...(sucursalId !== null ? { sucursalId } : {}),
      },
      // El id desempata dos movimientos del mismo instante: sin eso, el tramo
      // siguiente podía repetir uno y saltarse otro.
      order: { fecha: 'DESC', id: 'DESC' },
      ...(pagina !== undefined ? { skip: pagina.desde, take: pagina.cuantos } : {}),
    });
    return filas.map(movimientoStockDesdeOrm);
  }

  async listarPorReferencias(referenciaIds: string[]): Promise<MovimientoStock[]> {
    if (referenciaIds.length === 0) return [];
    const tenantId = TenantContext.currentTenantId();
    // SIN filtrar por local a propósito: la pregunta es "¿esta factura entró?",
    // y la mercadería entró al local donde se cargó. Filtrando por el local
    // activo, mirar el acuse desde otra sucursal diría que no entró nada.
    const filas = await this.dataSource.manager.find(MovimientoStockOrmEntity, {
      where: { tenantId, referenciaId: In(referenciaIds) },
    });
    return filas.map(movimientoStockDesdeOrm);
  }

  async localDeLaReferencia(referenciaId: string): Promise<string | null> {
    const tenantId = TenantContext.currentTenantId();
    // SIN filtrar por local, por lo mismo que `listarPorReferencias`: la
    // pregunta es justamente en qué local quedó.
    const fila = await this.dataSource.manager.findOne(MovimientoStockOrmEntity, {
      where: { tenantId, referenciaId },
    });
    return fila?.sucursalId ?? null;
  }

  async conLocalPorPrefijo(prefijo: string): Promise<Array<{ movimiento: MovimientoStock; local: string | null }>> {
    const tenantId = TenantContext.currentTenantId();
    // SIN filtrar por local, por lo mismo que `listarPorReferencias`. El
    // prefijo se escapa para LIKE: las referencias llevan ids y dos puntos,
    // pero un `_` o un `%` en un id no puede traer movimientos de otra venta.
    const escapado = prefijo.replace(/[\\%_]/g, (c) => `\\${c}`);
    const filas = await this.dataSource.manager
      .createQueryBuilder(MovimientoStockOrmEntity, 'm')
      .where('m.tenant_id = :tenantId', { tenantId })
      .andWhere(`m.referencia_id LIKE :prefijo ESCAPE '\\'`, { prefijo: `${escapado}%` })
      .orderBy('m.fecha', 'ASC')
      .getMany();
    return filas.map((fila) => ({ movimiento: movimientoStockDesdeOrm(fila), local: fila.sucursalId ?? null }));
  }

  async existeConReferencia(referenciaId: string): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(MovimientoStockOrmEntity, {
      where: { tenantId, referenciaId },
    });
    return fila !== null;
  }
}
