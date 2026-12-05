import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { FolioAnulado, FolioAnuladoRepository } from '../../../domain/repositories/folio-anulado.repository';
import { AmbienteDeEmisionPort } from '../../../domain/ports/ambiente-de-emision.port';
import { FolioAnuladoOrmEntity } from './folio-anulado.orm-entity';

/**
 * Se anota y se lee en el ambiente activo: los folios de certificación y los
 * de producción son numeraciones distintas (hallazgo F1.7, 01-12-2026).
 */
@Injectable()
export class TypeOrmFolioAnuladoRepository implements FolioAnuladoRepository {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  async registrar(anulado: FolioAnulado): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.manager.save(
      FolioAnuladoOrmEntity,
      filaDeAnulado(anulado, tenantId, this.ambiente.actual().nombre),
    );
  }

  async registrarUnaVez(anulado: FolioAnulado & { dteId?: string }): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    // El único (tenant, ambiente, tipo, folio) de la tabla decide: si ya
    // estaba, no se inserta nada y no es error. Preguntar antes y escribir
    // después dejaría pasar a los dos repartos del mismo evento.
    const resultado = await this.dataSource.manager
      .createQueryBuilder()
      .insert()
      .into(FolioAnuladoOrmEntity)
      .values(filaDeAnulado(anulado, tenantId, this.ambiente.actual().nombre))
      .orIgnore()
      .returning(['id'])
      .execute();
    return ((resultado.raw as unknown[] | undefined) ?? []).length > 0;
  }

  async delDocumento(dteId: string): Promise<number[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(FolioAnuladoOrmEntity, {
      where: { tenantId, dteId },
      order: { anuladoEn: 'ASC' },
    });
    return filas.map((f) => f.folio);
  }

  async delDiaChileno(dia: string): Promise<FolioAnulado[]> {
    const tenantId = TenantContext.currentTenantId();
    // El del ambiente activo y el sin ambiente (las filas de antes cuyo
    // ambiente no se supo, R1.8): igual que el documento sin ambiente en el
    // resumen, se cuenta antes que perderlo. Pero UNA vez por folio (hallazgo
    // R2.9, 02-12-2026): si el viejo sin ambiente y el del ambiente activo son
    // el mismo número, el resumen lo declaraba dos veces. Gana el que sabe su
    // ambiente.
    const filas: Array<{ tipoDte: number; folio: number; dia: string; motivo: string; anuladoEn: Date }> =
      await this.dataSource.query(
        `SELECT DISTINCT ON (tipo_dte, folio)
                tipo_dte AS "tipoDte", folio, to_char(dia, 'YYYY-MM-DD') AS dia, motivo, anulado_en AS "anuladoEn"
           FROM fiscal_folios_anulados
          WHERE tenant_id = $1 AND dia = $2::date AND (ambiente = $3 OR ambiente IS NULL)
          ORDER BY tipo_dte, folio, (ambiente IS NULL)`,
        [tenantId, dia, this.ambiente.actual().nombre],
      );
    return filas
      .sort((a, b) => a.folio - b.folio)
      .map((f) => ({
        tipoDte: f.tipoDte,
        folio: f.folio,
        dia: f.dia,
        motivo: f.motivo,
        anuladoEn: new Date(f.anuladoEn),
      }));
  }
}

/**
 * Exportada aparte para que la reemisión inserte el registro con SU manager,
 * dentro de la misma transacción que cambia el folio del documento.
 */
export function filaDeAnulado(
  anulado: FolioAnulado & { dteId?: string },
  tenantId: string,
  ambiente: string,
): FolioAnuladoOrmEntity {
  const fila = new FolioAnuladoOrmEntity();
  fila.id = randomUUID();
  fila.tenantId = tenantId;
  fila.ambiente = ambiente;
  fila.tipoDte = anulado.tipoDte;
  fila.folio = anulado.folio;
  fila.dia = anulado.dia;
  fila.motivo = anulado.motivo;
  fila.dteId = anulado.dteId ?? null;
  fila.anuladoEn = anulado.anuladoEn;
  return fila;
}
