import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { NotaCredito } from '../../../domain/entities/nota-credito.entity';
import { NotaCreditoRepository } from '../../../domain/repositories/nota-credito.repository';
import { EstadoComprobante } from '../../../domain/value-objects/estado-comprobante.vo';
import { ComprobanteNoEditableException } from '../../../ventas.exceptions';
import { NotaCreditoOrmEntity } from './nota-credito.orm-entity';
import { notaCreditoAOrm, notaCreditoDesdeOrm } from './ventas-orm.mapper';
import { guardarLineas, cargarLineas, cargarLineasBatch } from './lineas-venta.store';
import { exigirElLocalDeLaNota, localDeLaNota } from './local-de-la-nota';

/**
 * Adapter TypeORM de `NotaCreditoRepository` (Track F3). `totalAcreditadoPara`
 * reconstruye cada NC vigente (con sus líneas) y suma `totales().total` con el
 * MISMO cálculo de dominio que usa el in-memory — nunca reimplementa la suma
 * en SQL, porque el redondeo de `Money`/`TasaIva` es lógica de dominio, no de
 * infraestructura. Es menos eficiente que un `SUM` en SQL, pero correcto por
 * construcción; optimizarlo (p. ej. una columna de total denormalizada) queda
 * para si el volumen real lo pide.
 */
@Injectable()
export class TypeOrmNotaCreditoRepository implements NotaCreditoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(nota: NotaCredito): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      const sucursalId = await localDeLaNota(
        manager,
        NotaCreditoOrmEntity,
        tenantId,
        nota.id.toString(),
        'hacer la nota de crédito',
      );
      const fila = notaCreditoAOrm(nota, tenantId, sucursalId);
      await manager.save(NotaCreditoOrmEntity, fila);
      await guardarLineas(manager, nota.id.toString(), 'nota_credito', nota.lineas);
      await encolarEnOutbox(manager, tenantId, nota.id.toString(), nota.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<NotaCredito | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(NotaCreditoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    const lineas = await cargarLineas(this.dataSource.manager, fila.id, 'nota_credito');
    return notaCreditoDesdeOrm(fila, lineas);
  }

  async listar(comprobanteId?: UniqueEntityId): Promise<NotaCredito[]> {
    const tenantId = TenantContext.currentTenantId();
    const where: Record<string, unknown> = { tenantId };
    if (comprobanteId) {
      where.comprobanteId = comprobanteId.toString();
    }
    // El listado de un local muestra SUS devoluciones; el de "Todos los locales",
    // las de todos. Las de una venta puntual se ven siempre todas: la venta se
    // abre desde cualquier local y lo que se le devolvió es parte de ella.
    const local = SucursalContext.filtro();
    if (!comprobanteId && local !== null) {
      where.sucursalId = local;
    }
    const filas = await this.dataSource.manager.find(NotaCreditoOrmEntity, { where });
    const lineasPorDocumento = await cargarLineasBatch(
      this.dataSource.manager,
      filas.map((f) => f.id),
      'nota_credito',
    );
    return filas.map((fila) => notaCreditoDesdeOrm(fila, lineasPorDocumento.get(fila.id) ?? []));
  }

  async totalAcreditadoPara(comprobanteId: UniqueEntityId): Promise<Money> {
    return this.totalAcreditadoParaConManager(comprobanteId, this.dataSource.manager);
  }

  private async totalAcreditadoParaConManager(comprobanteId: UniqueEntityId, manager: EntityManager): Promise<Money> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await manager.find(NotaCreditoOrmEntity, {
      where: { tenantId, comprobanteId: comprobanteId.toString() },
    });
    // TODA LA QUE YA DEVOLVIÓ cuenta contra el tope, no solo la emitida o la
    // aceptada: la rechazada y la anulada después de emitirse ya devolvieron la
    // plata y el stock, y nada lo deshace (S15, auditoría del 12-11). Contando
    // solo las vigentes, otra nota por el total de la venta devolvía dos veces.
    // La que nunca se emitió no tiene número y no cuenta.
    const vigentes = filas.filter((f) => f.correlativo !== null);
    const lineasPorDocumento = await cargarLineasBatch(
      manager,
      vigentes.map((f) => f.id),
      'nota_credito',
    );
    let acumulado = Money.cero();
    for (const fila of vigentes) {
      const nota = notaCreditoDesdeOrm(fila, lineasPorDocumento.get(fila.id) ?? []);
      acumulado = acumulado.sumar(nota.totales().total);
    }
    return acumulado;
  }

  async proximoCorrelativo(): Promise<number> {
    return this.proximoCorrelativoConManager(this.dataSource.manager);
  }

  private async proximoCorrelativoConManager(manager: EntityManager): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const raw = await manager
      .createQueryBuilder(NotaCreditoOrmEntity, 'n')
      .select('MAX(n.correlativo)', 'maximo')
      .where('n.tenant_id = :tenantId', { tenantId })
      .getRawOne<{ maximo: number | null }>();
    return (raw?.maximo ?? 0) + 1;
  }

  /**
   * Track F5 (tope) + Track P2 (correlativo, cerrado después): toma DOS
   * advisory locks transaccionales, no uno. El primero,
   * `hashtext(comprobanteId)`, serializa el TOPE (dos NC concurrentes contra
   * el MISMO comprobante). El segundo, `hashtext(tenantId+':nota-credito')`,
   * serializa el CORRELATIVO (que es tenant-wide, no por comprobante) — sin
   * este segundo lock, dos NC emitidas concurrentemente contra DOS
   * comprobantes DISTINTOS podían pasar el primer lock sin problema (ids
   * distintos) pero igual leer el mismo `MAX(numero)` antes de que ninguna
   * escribiera, repitiendo el correlativo. Postgres permite tomar varios
   * advisory locks en la misma transacción sin problema; ambos se liberan
   * juntos al hacer commit/rollback.
   *
   * P5 (emitir idempotente): la nota se relee DENTRO de los candados. Sin la
   * relectura, el doble POST de emitir sobre la MISMA nota (la copia del caso
   * de uso todavía decía 'borrador') tomaba otro correlativo, la volvía a
   * sumar contra el tope del comprobante y pisaba la fila. Mismo defecto y
   * mismo arreglo que `emitirConCorrelativo` del comprobante.
   */
  async emitirConTope(
    comprobanteId: UniqueEntityId,
    notaId: UniqueEntityId,
    emitir: (yaAcreditado: Money, proximoCorrelativo: number) => NotaCredito,
  ): Promise<NotaCredito> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [comprobanteId.toString()]);
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}:nota-credito`]);

      const filaActual = await manager.findOne(NotaCreditoOrmEntity, {
        where: { id: notaId.toString(), tenantId },
      });
      if (filaActual !== null && filaActual.correlativo !== null) {
        const lineas = await cargarLineas(manager, filaActual.id, 'nota_credito');
        return notaCreditoDesdeOrm(filaActual, lineas);
      }
      if (filaActual !== null && !EstadoComprobante.desdeCodigo(filaActual.estado).esBorrador()) {
        // La misma guarda que `asegurarBorrador()`, sobre la fila fresca.
        throw new ComprobanteNoEditableException(notaId.toString());
      }
      const sucursalId = filaActual?.sucursalId ?? SucursalContext.paraEscribir('emitir la nota de crédito');
      exigirElLocalDeLaNota(sucursalId, 'emitir la nota de crédito');

      const yaAcreditado = await this.totalAcreditadoParaConManager(comprobanteId, manager);
      const proximoNumero = await this.proximoCorrelativoConManager(manager);

      const nota = emitir(yaAcreditado, proximoNumero); // puede lanzar (tope excedido): revierte la tx entera

      const fila = notaCreditoAOrm(nota, tenantId, sucursalId);
      await manager.save(NotaCreditoOrmEntity, fila);
      await guardarLineas(manager, nota.id.toString(), 'nota_credito', nota.lineas);
      await encolarEnOutbox(manager, tenantId, nota.id.toString(), nota.domainEvents);
      return nota;
    });
  }
}
