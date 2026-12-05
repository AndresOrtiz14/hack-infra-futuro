import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * En qué local quedó cada venta y cada nota (de crédito o de débito), leído de sus tablas.
 *
 * El local no vive en los agregados (ver `ventas-orm.mapper.ts`: lo decide el
 * repositorio al guardar), así que los DTO no lo pueden sacar de ahí. Las
 * pantallas lo necesitan para la columna "Local" en "Todos los locales" y para
 * proponer, al hacer una nota desde ahí, el local donde se hizo la venta.
 */
@Injectable()
export class LocalDeDocumentosQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `notaId → sucursalId`. */
  async deNotasDeCredito(ids: readonly string[]): Promise<Map<string, string>> {
    return this.localesEn('notas_credito', ids);
  }

  /** `notaId → sucursalId`, de las notas de débito. */
  async deNotasDeDebito(ids: readonly string[]): Promise<Map<string, string>> {
    return this.localesEn('notas_debito', ids);
  }

  /** `ventaId → sucursalId`. */
  async deVentas(ids: readonly string[]): Promise<Map<string, string>> {
    return this.localesEn('comprobantes_venta', ids);
  }

  private async localesEn(
    tabla: 'notas_credito' | 'notas_debito' | 'comprobantes_venta',
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const filas: Array<{ id: string; sucursal_id: string }> = await this.dataSource.query(
      `SELECT id, sucursal_id FROM ${tabla}
        WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND sucursal_id IS NOT NULL`,
      [TenantContext.currentTenantId(), unicos],
    );
    return new Map(filas.map((f) => [f.id, f.sucursal_id]));
  }
}
