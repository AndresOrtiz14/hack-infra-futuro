import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { AvisoDeFolios } from '../../../domain/entities/aviso-de-folios.entity';
import { NivelFolios } from '../../../domain/events/folios-por-acabarse.event';
import { AvisoDeFoliosRepository } from '../../../domain/repositories/aviso-de-folios.repository';
import { AvisoDeFoliosOrmEntity } from './aviso-de-folios.orm-entity';

/** Adapter TypeORM de `AvisoDeFoliosRepository`. */
@Injectable()
export class TypeOrmAvisoDeFoliosRepository implements AvisoDeFoliosRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async buscar(tipoDte: number): Promise<AvisoDeFolios | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(AvisoDeFoliosOrmEntity, { where: { tenantId, tipoDte } });
    if (fila === null) {
      return null;
    }
    return AvisoDeFolios.desdePersistencia(
      {
        tipoDte: fila.tipoDte,
        nivelAvisado: fila.nivelAvisado as NivelFolios | null,
        cafsAvisados: fila.cafsAvisados,
      },
      UniqueEntityId.desde(fila.id),
    );
  }

  /**
   * Upsert por (negocio, tipo) contra el índice único, y el evento al buzón en
   * la misma transacción: si lo avisado no quedó escrito, el aviso tampoco sale.
   */
  async guardar(aviso: AvisoDeFolios): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO fiscal_avisos_de_folios (id, tenant_id, tipo_dte, nivel_avisado, cafs_avisados, avisado_en)
         VALUES ($1, $2, $3, $4, $5::jsonb, now())
         ON CONFLICT (tenant_id, tipo_dte) DO UPDATE
           SET nivel_avisado = EXCLUDED.nivel_avisado,
               cafs_avisados = EXCLUDED.cafs_avisados,
               avisado_en = EXCLUDED.avisado_en`,
        [aviso.id.toString(), tenantId, aviso.tipoDte, aviso.nivelAvisado, JSON.stringify(aviso.cafsAvisados)],
      );
      await encolarEnOutbox(manager, tenantId, aviso.id.toString(), aviso.domainEvents);
    });
  }
}
