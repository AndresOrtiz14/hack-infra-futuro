import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { DestinoPorMedio, DestinoPorMedioRepository } from '../../../domain/repositories/destino-por-medio.repository';
import { CodigoMedioPago } from '../../../domain/value-objects/medio-pago.vo';
import { DestinoPorMedioOrmEntity } from './destino-por-medio.orm-entity';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import {
  CuentaNoEncontradaException,
  DestinoPorMedioInvalidoException,
} from '../../../tesoreria.exceptions';

/**
 * El mapa medio → cuenta, por local.
 *
 * LA RESOLUCIÓN CAE AL NEGOCIO SI EL LOCAL NO TIENE LO SUYO: si el local
 * activo no configuró un medio, se busca la configuración sin local (la del
 * negocio). Es lo que hace que un negocio de un solo local no tenga que
 * configurar dos veces, y que un local nuevo herede la cuenta de tarjeta y
 * banco del negocio (que son del negocio, no del cajón) mientras que su Caja
 * de efectivo sí es propia.
 */
@Injectable()
export class TypeOrmDestinoPorMedioRepository implements DestinoPorMedioRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(): Promise<DestinoPorMedio[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const delNegocio = await this.dataSource.manager.find(DestinoPorMedioOrmEntity, {
      where: { tenantId, sucursalId: IsNull() },
    });
    const delLocal =
      local === null
        ? []
        : await this.dataSource.manager.find(DestinoPorMedioOrmEntity, {
            where: { tenantId, sucursalId: local },
          });
    // El local pisa al negocio, medio por medio.
    const mapa = new Map<string, string>();
    for (const fila of delNegocio) mapa.set(fila.medioPago, fila.cuentaId);
    for (const fila of delLocal) mapa.set(fila.medioPago, fila.cuentaId);
    return [...mapa.entries()].map(([medio, cuentaId]) => ({
      medio: medio as CodigoMedioPago,
      cuentaId: UniqueEntityId.desde(cuentaId),
    }));
  }

  /** Ver por qué existe en el puerto: es `listar()` SIN la herencia del negocio. */
  async listarDelAlcance(): Promise<DestinoPorMedio[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(DestinoPorMedioOrmEntity, {
      where: { tenantId, sucursalId: local === null ? IsNull() : local },
    });
    return filas.map((fila) => ({
      medio: fila.medioPago as CodigoMedioPago,
      cuentaId: UniqueEntityId.desde(fila.cuentaId),
    }));
  }

  async cuentaPara(medio: CodigoMedioPago): Promise<UniqueEntityId | null> {
    const todos = await this.listar();
    return todos.find((d) => d.medio === medio)?.cuentaId ?? null;
  }

  async guardar(destinos: DestinoPorMedio[]): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    await this.dataSource.transaction(async (manager) => {
      await manager.query(`SET LOCAL lock_timeout = '5s'`);
      // RE-VERIFICACIÓN BAJO EL LOCK (el espejo del incidente del 23-08): el
      // caso de uso valida "la cuenta está activa" ANTES de esta transacción,
      // y en esa ventana cabe un desactivar. Acá se toma la fila de cada
      // cuenta con FOR UPDATE — el mismo candado que toma la desactivación —
      // y se decide sobre el estado real: si la cuenta se apagó en el medio,
      // este guardado rebota en vez de dejar el mapa apuntando a una caja
      // muerta (cobros "pagados" que no entran a ninguna parte).
      //
      // ORDENADAS POR ID, como toda toma de más de una fila de
      // `tesoreria_cajas` (ver `transferirAtomico`): sin el orden, dos
      // guardados simultáneos del mapa podrían ciclarse.
      const ids = [...new Set(destinos.map((d) => d.cuentaId.toString()))].sort();
      for (const id of ids) {
        const fila = await manager
          .createQueryBuilder(CuentaOrmEntity, 'cuenta')
          .setLock('pessimistic_write')
          .where('cuenta.id = :id', { id })
          .andWhere('cuenta.tenant_id = :tenantId', { tenantId })
          .getOne();
        if (fila === null) {
          throw new CuentaNoEncontradaException(id);
        }
        if (!fila.activa) {
          throw new DestinoPorMedioInvalidoException(
            `La cuenta ${fila.nombre} está desactivada: elige una activa`,
          );
        }
      }
      // Reemplazo completo del mapa de ESTE alcance (local o negocio): lo que
      // no viene se borra, así el PUT es idempotente y no deja huérfanos.
      await manager.delete(DestinoPorMedioOrmEntity, {
        tenantId,
        sucursalId: local === null ? IsNull() : local,
      });
      const filas = destinos.map((d) => {
        const fila = new DestinoPorMedioOrmEntity();
        fila.id = randomUUID();
        fila.tenantId = tenantId;
        fila.sucursalId = local;
        fila.medioPago = d.medio;
        fila.cuentaId = d.cuentaId.toString();
        fila.actualizadoEn = new Date();
        return fila;
      });
      if (filas.length > 0) {
        await manager.save(DestinoPorMedioOrmEntity, filas);
      }
    });
  }
}
