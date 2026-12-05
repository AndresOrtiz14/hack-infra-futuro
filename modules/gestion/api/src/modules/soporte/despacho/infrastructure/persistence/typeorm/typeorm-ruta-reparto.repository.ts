import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  RutaReparto,
  type EstadoParada,
  type EstadoRuta,
} from '../../../domain/entities/ruta-reparto.entity';
import { RutaRepartoRepository } from '../../../domain/repositories/ruta-reparto.repository';
import { ParadaRutaOrmEntity, RutaRepartoOrmEntity } from './ruta-reparto.orm-entity';

/** Adapter TypeORM de `RutaRepartoRepository`. */
@Injectable()
export class TypeOrmRutaRepartoRepository implements RutaRepartoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(ruta: RutaReparto): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction((manager) => this.escribir(manager, ruta, tenantId));
  }

  /**
   * LA RUTA TOMADA MIENTRAS SE MARCA UNA PARADA (re-auditoría del 19-10).
   *
   * Marcar leía la ruta sin candado y la guardaba entera: dos paradas marcadas
   * a la vez se pisaban (la segunda reescribía la primera con su copia vieja),
   * y el doble toque en "Entregada" podía emitir dos boletas. Con la fila
   * tomada, el segundo espera y lee lo que dejó el primero. La ruta se guarda
   * al final, en la misma transacción: si `trabajo` falla (la boleta no
   * salió), la parada no queda marcada.
   */
  async conCandado<R>(id: UniqueEntityId, trabajo: (ruta: RutaReparto) => Promise<R>): Promise<R | null> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      const fila = await manager
        .createQueryBuilder(RutaRepartoOrmEntity, 'r')
        .setLock('pessimistic_write')
        .where('r.id = :id', { id: id.toString() })
        .andWhere('r.tenant_id = :tenantId', { tenantId })
        .getOne();
      if (fila === null) return null;
      const ruta = await this.rehidratar(fila, manager);
      const resultado = await trabajo(ruta);
      await this.escribir(manager, ruta, tenantId);
      return resultado;
    });
  }

  private async escribir(manager: EntityManager, ruta: RutaReparto, tenantId: string): Promise<void> {
    const existente = await manager.findOne(RutaRepartoOrmEntity, {
      where: { id: ruta.id.toString(), tenantId },
      select: { id: true, sucursalId: true },
    });
    const fila = new RutaRepartoOrmEntity();
    fila.id = ruta.id.toString();
    fila.tenantId = tenantId;
    fila.sucursalId = existente?.sucursalId ?? SucursalContext.paraEscribir('armar la ruta');
    fila.nombre = ruta.nombre;
    fila.fecha = ruta.fecha.toISOString().slice(0, 10);
    fila.estado = ruta.estado;
    fila.repartidorId = ruta.repartidorId?.toString() ?? null;
    await manager.save(RutaRepartoOrmEntity, fila);

    // Mismo criterio que las líneas de un remito: se borra y se reinserta.
    // Las paradas siempre se reescriben completas desde el agregado, así que
    // un diff fila por fila costaría más y daría lo mismo.
    await manager.delete(ParadaRutaOrmEntity, { rutaId: fila.id });
    if (ruta.paradas.length > 0) {
      await manager.insert(
        ParadaRutaOrmEntity,
        ruta.paradas.map((p) => ({
          id: p.id.toString(),
          rutaId: fila.id,
          pedidoId: p.pedidoId.toString(),
          orden: p.orden,
          estado: p.estado,
          notas: p.notas,
          cobrado: p.cobrado,
          medioPago: p.medioPago,
          envasesDejados: p.envasesDejados,
          envasesRecuperados: p.envasesRecuperados,
          devoluciones: p.devoluciones,
        })),
      );
    }
  }

  async buscarPorId(id: UniqueEntityId): Promise<RutaReparto | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(RutaRepartoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila === null ? null : this.rehidratar(fila);
  }

  async rutasAbiertasCon(pedidoId: UniqueEntityId): Promise<UniqueEntityId[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ id: string }> = await this.dataSource.manager
      .createQueryBuilder(RutaRepartoOrmEntity, 'r')
      .innerJoin(ParadaRutaOrmEntity, 'p', 'p.ruta_id = r.id')
      .select('DISTINCT r.id', 'id')
      .where('r.tenant_id = :tenantId', { tenantId })
      .andWhere('p.pedido_id = :pedidoId', { pedidoId: pedidoId.toString() })
      .andWhere("r.estado <> 'cerrada'")
      .getRawMany();
    return filas.map((f) => UniqueEntityId.desde(f.id));
  }

  async listarDelDia(fecha: Date): Promise<RutaReparto[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(RutaRepartoOrmEntity, {
      where: {
        tenantId,
        fecha: fecha.toISOString().slice(0, 10),
        ...(local !== null ? { sucursalId: local } : {}),
      },
      order: { nombre: 'ASC' },
    });
    return Promise.all(filas.map((fila) => this.rehidratar(fila)));
  }

  private async rehidratar(
    fila: RutaRepartoOrmEntity,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<RutaReparto> {
    const paradas = await manager.find(ParadaRutaOrmEntity, {
      where: { rutaId: fila.id },
      order: { orden: 'ASC' },
    });
    return RutaReparto.desdePersistencia(
      {
        nombre: fila.nombre,
        // Mediodía: una fecha sin hora leída como UTC retrocede un día en Chile.
        fecha: new Date(`${fila.fecha}T12:00:00`),
        estado: fila.estado as EstadoRuta,
        repartidorId: fila.repartidorId === null ? null : UniqueEntityId.desde(fila.repartidorId),
        paradas: paradas.map((p) => ({
          id: UniqueEntityId.desde(p.id),
          pedidoId: UniqueEntityId.desde(p.pedidoId),
          orden: p.orden,
          estado: p.estado as EstadoParada,
          notas: p.notas,
          cobrado: p.cobrado ?? null,
          medioPago: p.medioPago ?? null,
          envasesDejados: p.envasesDejados ?? 0,
          envasesRecuperados: p.envasesRecuperados ?? 0,
          devoluciones: p.devoluciones ?? [],
        })),
      },
      UniqueEntityId.desde(fila.id),
    );
  }
}
