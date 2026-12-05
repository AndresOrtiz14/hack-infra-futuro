import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CajaDeUnLocal, CajasDeLosLocalesPort, LocalDeLaCaja } from '../../../application/ports/cajas-de-los-locales.port';

/**
 * Cumple `CajasDeLosLocalesPort`: las CAJAS activas (efectivo) de cada local,
 * con el nombre del local, sin la frontera del local de la sesión. Lee la tabla
 * de locales de tenancy sin escribirla.
 */
@Injectable()
export class CajasDeLosLocalesQuery extends CajasDeLosLocalesPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async localesDe(cuentaIds: readonly string[]): Promise<Map<string, LocalDeLaCaja | null>> {
    const unicos = [...new Set(cuentaIds.filter(Boolean))];
    const resultado = new Map<string, LocalDeLaCaja | null>(unicos.map((id) => [id, null]));
    if (unicos.length === 0) return resultado;
    const filas: Array<{ id: string; sucursal_id: string; nombre: string }> = await this.dataSource.query(
      `SELECT k.id, s.id AS sucursal_id, s.nombre
         FROM tesoreria_cajas k
         JOIN tenancy_sucursales s ON s.id = k.sucursal_id AND s.tenant_id = k.tenant_id AND s.activa
        WHERE k.tenant_id = $1 AND k.id::text = ANY($2::text[]) AND k.tipo = 'caja' AND k.activa`,
      [TenantContext.currentTenantId(), unicos],
    );
    for (const f of filas) {
      const id = unicos.find((u) => u.toLowerCase() === f.id.toLowerCase()) ?? f.id;
      resultado.set(id, { sucursalId: f.sucursal_id, nombre: f.nombre });
    }
    return resultado;
  }

  async cajas(salvoDe: string | null): Promise<CajaDeUnLocal[]> {
    const filas: Array<{ id: string; nombre: string; sucursal_id: string; local: string }> = await this.dataSource.query(
      `SELECT k.id, k.nombre, s.id AS sucursal_id, s.nombre AS local
         FROM tesoreria_cajas k
         JOIN tenancy_sucursales s ON s.id = k.sucursal_id AND s.tenant_id = k.tenant_id AND s.activa
        WHERE k.tenant_id = $1 AND k.tipo = 'caja' AND k.activa
          AND ($2::uuid IS NULL OR k.sucursal_id <> $2::uuid)
        ORDER BY s.es_casa_matriz DESC, s.nombre, k.es_principal DESC, k.nombre`,
      [TenantContext.currentTenantId(), salvoDe],
    );
    return filas.map((f) => ({ id: f.id, nombre: f.nombre, sucursalId: f.sucursal_id, local: f.local }));
  }
}
