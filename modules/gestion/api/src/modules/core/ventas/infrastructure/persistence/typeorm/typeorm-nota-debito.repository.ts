import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { NotaDebito } from '../../../domain/entities/nota-debito.entity';
import { NotaDebitoRepository } from '../../../domain/repositories/nota-debito.repository';
import { EstadoComprobante } from '../../../domain/value-objects/estado-comprobante.vo';
import { ComprobanteNoEditableException } from '../../../ventas.exceptions';
import { NotaDebitoOrmEntity } from './nota-debito.orm-entity';
import { notaDebitoAOrm, notaDebitoDesdeOrm } from './ventas-orm.mapper';
import { guardarLineas, cargarLineas, cargarLineasBatch } from './lineas-venta.store';
import { exigirElLocalDeLaNota, localDeLaNota } from './local-de-la-nota';

/** Adapter TypeORM de `NotaDebitoRepository` (Track F3). Ver `typeorm-nota-credito.repository.ts` para las convenciones (misma forma, sin tope). */
@Injectable()
export class TypeOrmNotaDebitoRepository implements NotaDebitoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(nota: NotaDebito): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      const sucursalId = await localDeLaNota(
        manager,
        NotaDebitoOrmEntity,
        tenantId,
        nota.id.toString(),
        'hacer la nota de débito',
      );
      const fila = notaDebitoAOrm(nota, tenantId, sucursalId);
      await manager.save(NotaDebitoOrmEntity, fila);
      await guardarLineas(manager, nota.id.toString(), 'nota_debito', nota.lineas);
      await encolarEnOutbox(manager, tenantId, nota.id.toString(), nota.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<NotaDebito | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(NotaDebitoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    const lineas = await cargarLineas(this.dataSource.manager, fila.id, 'nota_debito');
    return notaDebitoDesdeOrm(fila, lineas);
  }

  async listar(comprobanteId?: UniqueEntityId): Promise<NotaDebito[]> {
    const tenantId = TenantContext.currentTenantId();
    const where: Record<string, unknown> = { tenantId };
    if (comprobanteId) {
      where.comprobanteId = comprobanteId.toString();
    }
    const filas = await this.dataSource.manager.find(NotaDebitoOrmEntity, { where });
    const lineasPorDocumento = await cargarLineasBatch(
      this.dataSource.manager,
      filas.map((f) => f.id),
      'nota_debito',
    );
    return filas.map((fila) => notaDebitoDesdeOrm(fila, lineasPorDocumento.get(fila.id) ?? []));
  }

  async proximoCorrelativo(): Promise<number> {
    return this.proximoCorrelativoConManager(this.dataSource.manager);
  }

  private async proximoCorrelativoConManager(manager: EntityManager): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const raw = await manager
      .createQueryBuilder(NotaDebitoOrmEntity, 'n')
      .select('MAX(n.correlativo)', 'maximo')
      .where('n.tenant_id = :tenantId', { tenantId })
      .getRawOne<{ maximo: number | null }>();
    return (raw?.maximo ?? 0) + 1;
  }

  /**
   * Track P2: advisory lock por `tenantId` (correlativo de ND es tenant-wide,
   * sin split por tipo). P5: la nota se relee DENTRO del candado — si ya tiene
   * correlativo se devuelve tal cual, sin tomar otro ni pisar la fila (el
   * doble POST de emitir; ver `emitirConCorrelativo` del comprobante).
   */
  async emitirContraComprobante(
    comprobanteId: UniqueEntityId,
    notaId: UniqueEntityId,
    emitir: (proximoCorrelativo: number) => NotaDebito
  ): Promise<NotaDebito> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}:nota-debito`]);

      const filaActual = await manager.findOne(NotaDebitoOrmEntity, {
        where: { id: notaId.toString(), tenantId },
      });
      if (filaActual !== null && filaActual.correlativo !== null) {
        const lineas = await cargarLineas(manager, filaActual.id, 'nota_debito');
        return notaDebitoDesdeOrm(filaActual, lineas);
      }
      if (filaActual !== null && !EstadoComprobante.desdeCodigo(filaActual.estado).esBorrador()) {
        // La misma guarda que `asegurarBorrador()`, sobre la fila fresca.
        throw new ComprobanteNoEditableException(notaId.toString());
      }
      const sucursalId = filaActual?.sucursalId ?? SucursalContext.paraEscribir('emitir la nota de débito');
      exigirElLocalDeLaNota(sucursalId, 'emitir la nota de débito');

      const proximoNumero = await this.proximoCorrelativoConManager(manager);
      const nota = emitir(proximoNumero); // puede lanzar: revierte la tx entera

      const fila = notaDebitoAOrm(nota, tenantId, sucursalId);
      await manager.save(NotaDebitoOrmEntity, fila);
      await guardarLineas(manager, nota.id.toString(), 'nota_debito', nota.lineas);
      await encolarEnOutbox(manager, tenantId, nota.id.toString(), nota.domainEvents);
      return nota;
    });
  }
}
