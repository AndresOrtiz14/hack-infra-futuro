import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DecisionComercial, DteRecibido } from '../../../domain/entities/dte-recibido.entity';
import { DteRecibidoRepository } from '../../../domain/repositories/dte-recibido.repository';
import { DteRecibidoOrmEntity } from './dte-recibido.orm-entity';

@Injectable()
export class TypeOrmDteRecibidoRepository implements DteRecibidoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * El duplicado lo resuelve el índice único, no una consulta previa: entre
   * mirar y escribir cabe otro proceso leyendo el mismo correo. `orIgnore`
   * convierte el choque en "no insertó", que acá no es un error sino la
   * respuesta: ese documento ya estaba.
   */
  async guardarSiEsNuevo(documento: DteRecibido): Promise<boolean> {
    const resultado = await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(DteRecibidoOrmEntity)
      .values({
        id: documento.id.toString(),
        tenantId: TenantContext.currentTenantId(),
        tipoDte: documento.tipoDte,
        folio: documento.folio,
        rutEmisor: documento.rutEmisor,
        razonSocialEmisor: documento.razonSocialEmisor,
        rutReceptor: documento.rutReceptor,
        montoTotal: String(documento.montoTotal),
        fechaEmision: documento.fechaEmision,
        envioId: documento.envioId,
        nombreArchivo: documento.nombreArchivo,
        xml: documento.xml,
        estadoRecepcion: documento.estadoRecepcion,
        recibidoEn: documento.recibidoEn,
        respondidoEn: documento.respondidoEn,
        correoRemitente: documento.correoRemitente,
        codigoEnvio: documento.codigoEnvio === null ? null : String(documento.codigoEnvio),
        decisionComercial: documento.decisionComercial,
        motivoDecision: documento.motivoDecision,
        decididoEn: documento.decididoEn,
      })
      .orIgnore()
      // SIN `RETURNING`, `raw` vuelve vacío siempre (la tabla no tiene columnas
      // generadas) y todo documento nuevo se contaba como repetido (F5.6).
      .returning(['id'])
      .execute();

    return (resultado.raw as unknown[]).length > 0;
  }

  async yaRecibidos(
    documentos: { tipoDte: number; folio: number; rutEmisor: string }[],
  ): Promise<{ tipoDte: number; folio: number; rutEmisor: string }[]> {
    if (documentos.length === 0) return [];
    const tenantId = TenantContext.currentTenantId();

    const filas = await this.dataSource
      .createQueryBuilder(DteRecibidoOrmEntity, 'd')
      .select(['d.tipoDte', 'd.folio', 'd.rutEmisor'])
      .where('d.tenant_id = :tenantId', { tenantId })
      // UNA CONDICIÓN POR DOCUMENTO, con sus parámetros (F5.6). Antes era
      // `(tipo, folio, emisor) IN (:...claves)` con arreglos, y Postgres lo
      // rechaza ("input of anonymous composite types is not implemented"): el
      // intercambio no podía atender ningún correo contra la base de verdad.
      .andWhere(
        `(${documentos.map((_, i) => `(d.tipo_dte = :tipo${i} AND d.folio = :folio${i} AND d.rut_emisor = :emisor${i})`).join(' OR ')})`,
        Object.fromEntries(
          documentos.flatMap((d, i): [string, string | number][] => [
            [`tipo${i}`, d.tipoDte],
            [`folio${i}`, d.folio],
            [`emisor${i}`, d.rutEmisor],
          ]),
        ),
      )
      .getMany();

    return filas.map((f) => ({ tipoDte: f.tipoDte, folio: f.folio, rutEmisor: f.rutEmisor }));
  }

  async listar(limite: number): Promise<DteRecibido[]> {
    const filas = await this.dataSource.manager.find(DteRecibidoOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId() },
      order: { recibidoEn: 'DESC' },
      take: limite,
    });
    return filas.map(desdeOrm);
  }

  async buscarPorId(id: UniqueEntityId): Promise<DteRecibido | null> {
    const fila = await this.dataSource.manager.findOne(DteRecibidoOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    return fila === null ? null : desdeOrm(fila);
  }

  async tomarDecision(
    id: UniqueEntityId,
    decision: DecisionComercial,
    motivo: string | null,
    ahora: Date,
  ): Promise<boolean> {
    const resultado = await this.dataSource
      .createQueryBuilder()
      .update(DteRecibidoOrmEntity)
      .set({ decisionComercial: decision, motivoDecision: motivo, decididoEn: ahora })
      .where('id = :id AND tenant_id = :tenantId AND decision_comercial IS NULL AND estado_recepcion = 0', {
        id: id.toString(),
        tenantId: TenantContext.currentTenantId(),
      })
      .execute();
    return (resultado.affected ?? 0) > 0;
  }

  async deshacerDecision(id: UniqueEntityId): Promise<void> {
    await this.dataSource
      .createQueryBuilder()
      .update(DteRecibidoOrmEntity)
      .set({ decisionComercial: null, motivoDecision: null, decididoEn: null })
      .where('id = :id AND tenant_id = :tenantId', { id: id.toString(), tenantId: TenantContext.currentTenantId() })
      .execute();
  }
}

function desdeOrm(fila: DteRecibidoOrmEntity): DteRecibido {
  return DteRecibido.reconstituir(
    {
      tipoDte: fila.tipoDte,
      folio: fila.folio,
      rutEmisor: fila.rutEmisor,
      razonSocialEmisor: fila.razonSocialEmisor,
      rutReceptor: fila.rutReceptor,
      // `bigint` viaja como texto para no perder precisión; los montos del SII
      // entran holgados en un número, pero el driver igual lo entrega string.
      montoTotal: Number(fila.montoTotal),
      // La columna `date` vuelve como string con el driver de pg, pero TypeORM
      // la tipa laxo: se normaliza por si llega como Date.
      fechaEmision:
        typeof fila.fechaEmision === 'string'
          ? fila.fechaEmision
          : new Date(fila.fechaEmision).toISOString().slice(0, 10),
      envioId: fila.envioId,
      nombreArchivo: fila.nombreArchivo,
      xml: fila.xml,
      estadoRecepcion: fila.estadoRecepcion,
      recibidoEn: fila.recibidoEn,
      respondidoEn: fila.respondidoEn,
      correoRemitente: fila.correoRemitente ?? null,
      codigoEnvio: fila.codigoEnvio === null || fila.codigoEnvio === undefined ? null : Number(fila.codigoEnvio),
      decisionComercial: (fila.decisionComercial as DecisionComercial | null) ?? null,
      motivoDecision: fila.motivoDecision ?? null,
      decididoEn: fila.decididoEn ?? null,
    },
    UniqueEntityId.desde(fila.id),
  );
}
