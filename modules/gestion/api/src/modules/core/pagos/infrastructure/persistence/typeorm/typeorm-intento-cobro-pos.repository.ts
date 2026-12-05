import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, IsNull, MoreThanOrEqual, Not } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { IntentoCobroPos } from '../../../domain/entities/intento-cobro-pos.entity';
import { CODIGOS_VIVOS } from '../../../domain/value-objects/estado-intento-pos.vo';
import {
  IntentoCobroPosRepository,
  IntentoDeUnNegocio,
  ResultadoDeCrearIntento,
} from '../../../domain/repositories/intento-cobro-pos.repository';
import { IdDeCobroEnUsoException, IntentoCobroPosModificadoException } from '../../../pagos.exceptions';
import { IntentoCobroPosOrmEntity } from './intento-cobro-pos.orm-entity';
import { intentoAOrm, intentoDesdeOrm } from './pagos-orm.mapper';

/** Los estados que ocupan la venta: los vivos y el aprobado (índice `UQ_pagos_intento_vivo_o_aprobado_por_venta`). */
const OCUPAN_LA_VENTA = [...CODIGOS_VIVOS, 'aprobado'];

/** Cuántos intentos mira el barrido por vuelta: lo que no alcanza, entra en la siguiente. */
const LIMITE_DEL_BARRIDO = 500;

/**
 * Adapter TypeORM de `IntentoCobroPosRepository`.
 *
 * Crear es un INSERT ... ON CONFLICT DO NOTHING: el índice único (una venta,
 * un cobro vivo o aprobado) y la clave primaria (el id que puso la pantalla)
 * deciden entre dos pedidos a la vez, sin ventana entre preguntar y escribir.
 *
 * Guardar es un UPDATE condicionado a la versión leída, con los eventos en el
 * outbox dentro de la misma transacción: el que pierde no escribe ni la fila
 * ni sus eventos.
 */
@Injectable()
export class TypeOrmIntentoCobroPosRepository implements IntentoCobroPosRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async crear(intento: IntentoCobroPos): Promise<ResultadoDeCrearIntento> {
    const tenantId = TenantContext.currentTenantId();
    // Tres vueltas: si el cobro que estorbaba termina entre el INSERT y la
    // lectura (se canceló justo), la venta quedó libre y se vuelve a probar.
    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      const resultado = await this.dataSource.manager
        .createQueryBuilder()
        .insert()
        .into(IntentoCobroPosOrmEntity)
        // El cast es por la respuesta del proveedor (jsonb): `QueryDeepPartialEntity`
        // no sabe describir un Record y rechaza la entidad completa.
        .values(intentoAOrm(intento, tenantId) as QueryDeepPartialEntity<IntentoCobroPosOrmEntity>)
        .orIgnore()
        .returning(['id'])
        .execute();
      // Se mira `raw` y no `identifiers`: con ON CONFLICT DO NOTHING TypeORM
      // rellena `identifiers` aunque no haya insertado nada.
      if (((resultado.raw as unknown[] | undefined) ?? []).length > 0) {
        return { creado: true };
      }
      const mismo = await this.buscarPorId(intento.id);
      if (mismo !== null) {
        return { creado: false, existente: mismo };
      }
      if (intento.ventaId !== null) {
        const fila = await this.dataSource.manager.findOne(IntentoCobroPosOrmEntity, {
          where: { tenantId, ventaId: intento.ventaId.toString(), estado: In(OCUPAN_LA_VENTA) },
        });
        if (fila !== null) {
          return { creado: false, existente: intentoDesdeOrm(fila) };
        }
      }
    }
    // Lo único que queda es un id que ya usa OTRO negocio: no se le cuenta nada de él.
    throw new IdDeCobroEnUsoException(intento.id.toString());
  }

  async guardar(intento: IntentoCobroPos): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const fila = intentoAOrm(intento, tenantId);
    await this.dataSource.transaction(async (manager) => {
      // SOLO lo que cambia en la vida de un cobro. Lo que se fija al crearlo
      // (venta, monto, máquina, local, caja, quién) no se reescribe nunca.
      const cambios = {
        estado: fila.estado,
        referenciaProveedor: fila.referenciaProveedor,
        motivoRechazo: fila.motivoRechazo,
        respuestaProveedor: fila.respuestaProveedor,
        codigoAutorizacion: fila.codigoAutorizacion,
        tarjetaMarca: fila.tarjetaMarca,
        tarjetaUltimos4: fila.tarjetaUltimos4,
        tarjetaTipo: fila.tarjetaTipo,
        consultadoEn: fila.consultadoEn,
        resueltoEn: fila.resueltoEn,
        ventaRevisadaEn: fila.ventaRevisadaEn,
        sinVentaDesde: fila.sinVentaDesde,
        motivoSinVenta: fila.motivoSinVenta,
        version: intento.version + 1,
      };
      const resultado = await manager.update(
        IntentoCobroPosOrmEntity,
        { id: fila.id, tenantId, version: intento.version },
        cambios as QueryDeepPartialEntity<IntentoCobroPosOrmEntity>,
      );
      if (resultado.affected === 0) {
        throw new IntentoCobroPosModificadoException(fila.id);
      }
      await encolarEnOutbox(manager, tenantId, fila.id, intento.domainEvents);
    });
    intento.confirmarGuardado();
  }

  async buscarPorId(id: UniqueEntityId): Promise<IntentoCobroPos | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(IntentoCobroPosOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila !== null ? intentoDesdeOrm(fila) : null;
  }

  async listarVivosDeLaMaquina(terminalId: UniqueEntityId): Promise<IntentoCobroPos[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(IntentoCobroPosOrmEntity, {
      where: { tenantId, terminalId: terminalId.toString(), estado: In([...CODIGOS_VIVOS]) },
      order: { creado: 'DESC' },
    });
    return filas.map(intentoDesdeOrm);
  }

  async listarSinVenta(): Promise<IntentoCobroPos[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(IntentoCobroPosOrmEntity, {
      // El cancelado que el cliente igual pagó también es plata sin venta.
      where: { tenantId, estado: In(['aprobado', 'cancelado']), sinVentaDesde: Not(IsNull()) },
      order: { sinVentaDesde: 'DESC' },
    });
    return filas.map(intentoDesdeOrm);
  }

  async otroCobroDeLaVenta(ventaId: UniqueEntityId, intentoId: UniqueEntityId): Promise<IntentoCobroPos | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(IntentoCobroPosOrmEntity, {
      where: { tenantId, ventaId: ventaId.toString(), id: Not(intentoId.toString()), estado: In(OCUPAN_LA_VENTA) },
    });
    return fila !== null ? intentoDesdeOrm(fila) : null;
  }

  async listarVivosEnTodosLosNegocios(desde: Date): Promise<IntentoDeUnNegocio[]> {
    const filas = await this.dataSource.manager.find(IntentoCobroPosOrmEntity, {
      select: { id: true, tenantId: true, sucursalId: true },
      where: { estado: In([...CODIGOS_VIVOS]), creado: MoreThanOrEqual(desde) },
      order: { creado: 'ASC' },
      take: LIMITE_DEL_BARRIDO,
    });
    return filas.map((fila) => ({ tenantId: fila.tenantId, intentoId: fila.id, sucursalId: fila.sucursalId }));
  }

  async listarAprobadosPorRevisarEnTodosLosNegocios(hasta: Date): Promise<IntentoDeUnNegocio[]> {
    const filas = await this.dataSource.manager
      .createQueryBuilder(IntentoCobroPosOrmEntity, 'intento')
      .select(['intento.id', 'intento.tenantId', 'intento.sucursalId'])
      .where("intento.estado = 'aprobado'")
      .andWhere('intento.venta_id IS NOT NULL')
      .andWhere('intento.venta_revisada_en IS NULL')
      .andWhere('intento.resuelto_en <= :hasta', { hasta })
      .orderBy('intento.resueltoEn', 'ASC')
      .limit(LIMITE_DEL_BARRIDO)
      .getMany();
    return filas.map((fila) => ({ tenantId: fila.tenantId, intentoId: fila.id, sucursalId: fila.sucursalId }));
  }

  async buscarPorReferenciaEnTodosLosNegocios(referenciaProveedor: string): Promise<IntentoDeUnNegocio[]> {
    const filas = await this.dataSource.manager.find(IntentoCobroPosOrmEntity, {
      select: { id: true, tenantId: true, sucursalId: true },
      where: { referenciaProveedor },
    });
    return filas.map((fila) => ({ tenantId: fila.tenantId, intentoId: fila.id, sucursalId: fila.sucursalId }));
  }
}
