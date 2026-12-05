import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Between, DataSource, In } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Remito } from '../../../domain/entities/remito.entity';
import { RemitoRepository } from '../../../domain/repositories/remito.repository';
import { RemitoOrmEntity } from './remito.orm-entity';
import { remitoAOrm, remitoDesdeOrm } from './despacho-orm.mapper';
import { guardarItems, cargarItems, cargarItemsBatch } from './remito-items.store';

/**
 * Adapter TypeORM de `RemitoRepository`. `guardar` escribe la fila del
 * remito, sus ítems y sus eventos de dominio pendientes en el outbox en una
 * única transacción — mismo patrón que `TypeOrmComprobanteVentaRepository`
 * (ventas, Track F6).
 *
 * Nota sobre concurrencia (RN-06): a diferencia de `ComprobanteVentaRepository`
 * (que expone `emitirConNumero`, un método atómico con
 * `pg_advisory_xact_lock` que encierra leer-el-máximo + emitir + guardar en
 * una sola transacción — ver `typeorm-comprobante-venta.repository.ts`),
 * `RemitoRepository` NO declara un método equivalente: su contrato solo tiene
 * `proximoNumero()` (lectura) y `guardar()` (escritura) como pasos separados,
 * y así los invoca `EmitirRemitoUseCase` (dos llamadas independientes, sin
 * transacción compartida). Esta clase implementa `proximoNumero()` con el
 * mismo `SELECT MAX(numero)+1` que ventas usaba ANTES de blindarlo (Track P2),
 * pero replicar acá el candado de ventas requeriría cambiar la interfaz de
 * dominio y `EmitirRemitoUseCase` — fuera del alcance de esta tarea (solo
 * persistencia). Coordinarlo con quien pueda tocar `application/` y el
 * repositorio de dominio si se necesita la misma garantía que ventas.
 */
@Injectable()
export class TypeOrmRemitoRepository implements RemitoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(remito: Remito): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      // El local que ya tenía si existe, o el activo si es nuevo: una guía no
      // cambia de local porque la anulen parado en otro.
      const existente = await manager.findOne(RemitoOrmEntity, {
        where: { id: remito.id.toString(), tenantId },
        select: { id: true, sucursalId: true },
      });
      const fila = remitoAOrm(
        remito,
        tenantId,
        existente?.sucursalId ?? SucursalContext.paraEscribir('emitir la guía de despacho'),
      );
      await manager.save(RemitoOrmEntity, fila);
      await guardarItems(manager, remito.id.toString(), remito.items);
      await encolarEnOutbox(manager, tenantId, remito.id.toString(), remito.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Remito | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(RemitoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    const items = await cargarItems(this.dataSource.manager, fila.id);
    return remitoDesdeOrm(fila, items);
  }

  async pendientesDeFacturar(): Promise<Remito[]> {
    const tenantId = TenantContext.currentTenantId();
    // Las guías por facturar son las del local donde se está trabajando: la
    // mercadería salió de ahí y ahí se factura.
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(RemitoOrmEntity, {
      where: { tenantId, estado: 'emitido', ...(local !== null ? { sucursalId: local } : {}) },
    });
    const itemsPorRemito = await cargarItemsBatch(
      this.dataSource.manager,
      filas.map((f) => f.id),
    );
    return filas.map((fila) => remitoDesdeOrm(fila, itemsPorRemito.get(fila.id) ?? []));
  }

  async delPeriodo(desde: Date, hasta: Date): Promise<Remito[]> {
    const tenantId = TenantContext.currentTenantId();
    // Igual que las pendientes: las del local donde se está trabajando, o las
    // de todos en "Todos los locales".
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(RemitoOrmEntity, {
      where: {
        tenantId,
        estado: In(['emitido', 'facturado', 'anulado']),
        fecha: Between(desde, hasta),
        ...(local !== null ? { sucursalId: local } : {}),
      },
      order: { fecha: 'DESC', numero: 'DESC' },
    });
    const itemsPorRemito = await cargarItemsBatch(
      this.dataSource.manager,
      filas.map((f) => f.id),
    );
    return filas.map((fila) => remitoDesdeOrm(fila, itemsPorRemito.get(fila.id) ?? []));
  }

  async proximoNumero(): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const raw = await this.dataSource.manager
      .createQueryBuilder(RemitoOrmEntity, 'r')
      .select('MAX(r.numero)', 'maximo')
      .where('r.tenant_id = :tenantId', { tenantId })
      .getRawOne<{ maximo: number | null }>();
    return (raw?.maximo ?? 0) + 1;
  }
}
