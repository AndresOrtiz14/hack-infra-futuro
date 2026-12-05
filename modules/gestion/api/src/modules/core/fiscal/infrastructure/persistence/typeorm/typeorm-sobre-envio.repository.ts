import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { DocumentoTributario } from '../../../domain/entities/documento-tributario.entity';
import { SobreEnvio } from '../../../domain/entities/sobre-envio.entity';
import { SobreEnvioRepository } from '../../../domain/repositories/sobre-envio.repository';
import { SobreEnvioOrmEntity } from './sobre-envio.orm-entity';
import { DocumentoTributarioOrmEntity } from './documento-tributario.orm-entity';
import { documentoTributarioAOrm, sobreEnvioAOrm, sobreEnvioDesdeOrm } from './fiscal-orm.mapper';

/**
 * Adapter TypeORM de `SobreEnvioRepository` (Track G2). `guardarConDocumentos`
 * persiste sobre + DTEs + outbox en UNA transacción: sin eso, un crash entre
 * "sobre guardado" y "DTEs marcados" dejaría folios repetibles en un segundo
 * sobre.
 */
@Injectable()
export class TypeOrmSobreEnvioRepository implements SobreEnvioRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(sobre: SobreEnvio): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.manager.save(SobreEnvioOrmEntity, sobreEnvioAOrm(sobre, tenantId));
  }

  async buscarPorId(id: UniqueEntityId): Promise<SobreEnvio | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(SobreEnvioOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila ? sobreEnvioDesdeOrm(fila) : null;
  }

  async guardarConDocumentos(sobre: SobreEnvio, documentos: DocumentoTributario[]): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(SobreEnvioOrmEntity, sobreEnvioAOrm(sobre, tenantId));
      for (const documento of documentos) {
        await manager.save(DocumentoTributarioOrmEntity, documentoTributarioAOrm(documento, tenantId));
        await encolarEnOutbox(manager, tenantId, documento.id.toString(), documento.domainEvents);
      }
    });
  }

  async pendientesDeConsulta(ahora: Date): Promise<SobreEnvio[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(SobreEnvioOrmEntity, {
      where: { tenantId, estado: 'enviado', proximaConsultaEn: LessThanOrEqual(ahora) },
      order: { proximaConsultaEn: 'ASC' },
    });
    return filas.map(sobreEnvioDesdeOrm);
  }

  /**
   * Un UPDATE condicionado: Postgres bloquea la fila mientras la actualiza, así
   * que de dos corridas que llegan juntas la segunda vuelve a mirar la
   * condición con la consulta ya corrida a `hasta` y no toma nada.
   */
  async reclamarParaConsulta(id: UniqueEntityId, ahora: Date, hasta: Date): Promise<SobreEnvio | null> {
    const tenantId = TenantContext.currentTenantId();
    // Para UPDATE, TypeORM devuelve `[filas, cantidadAfectada]`.
    const [filas]: [Array<{ id: string }>, number] = await this.dataSource.query(
      `UPDATE sobres_envio
          SET proxima_consulta_en = $4
        WHERE id = $1 AND tenant_id = $2 AND estado = 'enviado' AND proxima_consulta_en <= $3
        RETURNING id`,
      [id.toString(), tenantId, ahora, hasta],
    );
    return filas.length > 0 ? this.buscarPorId(id) : null;
  }

  async atascadosEnEnvio(limite: Date): Promise<SobreEnvio[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(SobreEnvioOrmEntity, {
      where: { tenantId, estado: 'enviando', enviadoEn: LessThanOrEqual(limite) },
      order: { enviadoEn: 'ASC' },
    });
    return filas.map(sobreEnvioDesdeOrm);
  }
}
