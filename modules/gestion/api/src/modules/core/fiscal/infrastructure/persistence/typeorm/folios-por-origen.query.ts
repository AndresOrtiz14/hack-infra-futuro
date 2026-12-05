import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * EL FOLIO DE CADA VENTA, EL MISMO QUE LLEVA EL PAPEL.
 *
 * Fiscal asigna el folio al emitir, en la misma llamada de la venta, y con ese
 * número sale la boleta impresa. La venta en cambio recién lo guarda cuando el
 * SII acepta el documento, media hora después o más. En ese rato Mis ventas
 * mostraba el número interno, y el cliente que volvía con su boleta traía otro.
 *
 * Es de lectura y en lote: la lista de ventas trae muchas filas y preguntar por
 * cada una sería una consulta por renglón. Una venta tiene un solo documento
 * (el índice único de `documentos_tributarios`), así que no hay que elegir.
 */
@Injectable()
export class FoliosPorOrigenQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `documentoOrigenId → folio`. Lo que no tiene documento o folio no aparece. */
  async foliosDe(origenIds: readonly string[]): Promise<Map<string, number>> {
    const unicos = [...new Set(origenIds.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ documento_origen_id: string; folio: number | string }> = await this.dataSource.query(
      `SELECT documento_origen_id, folio
         FROM documentos_tributarios
        WHERE tenant_id = $1
          AND documento_origen_id = ANY($2::uuid[])
          AND folio IS NOT NULL`,
      [tenantId, unicos],
    );
    return new Map(filas.map((f) => [f.documento_origen_id, Number(f.folio)]));
  }
}
