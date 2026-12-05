import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DondeSeVendePort, ProductoEnUnLocal } from '../../../application/ports/donde-se-vende.port';

/**
 * Cumple `DondeSeVendePort` con la marca `se_vende` de la ficha de stock de
 * cada local. Lee la tabla de locales de tenancy sin escribirla, como el resto
 * de las consultas que necesitan el nombre de un local.
 */
@Injectable()
export class TypeOrmDondeSeVendeStore extends DondeSeVendePort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async locales(productoId: string): Promise<ProductoEnUnLocal[]> {
    const filas: Array<{ id: string; nombre: string; se_vende: boolean | null; saldo_actual: string | null }> =
      await this.dataSource.query(
        `SELECT s.id, s.nombre, st.se_vende, st.saldo_actual
           FROM tenancy_sucursales s
           LEFT JOIN inventario_stocks st
             ON st.tenant_id = s.tenant_id AND st.sucursal_id = s.id AND st.producto_id = $2
          WHERE s.tenant_id = $1 AND s.activa
          ORDER BY s.es_casa_matriz DESC, s.nombre`,
        [TenantContext.currentTenantId(), productoId],
      );
    return filas.map((f) => ({
      sucursalId: f.id,
      nombre: f.nombre,
      seVende: f.se_vende !== false,
      cantidad: f.saldo_actual === null ? null : Number(f.saldo_actual),
    }));
  }

  async cambiar(productoId: string, sucursalId: string, seVende: boolean): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // Si no tenía ficha en ese local se le abre en 0, con la marca ya puesta:
    // apagado igual tiene que poder tener un stock que se conserve. El índice
    // único (tenant, local, producto) resuelve la carrera con otra apertura.
    await this.dataSource.query(
      `INSERT INTO inventario_stocks (id, tenant_id, producto_id, sucursal_id, saldo_actual, stock_minimo, se_vende)
       VALUES ($1, $2, $3, $4, 0, 0, $5)
       ON CONFLICT (tenant_id, sucursal_id, producto_id) DO UPDATE SET se_vende = EXCLUDED.se_vende`,
      [randomUUID(), tenantId, productoId, sucursalId, seVende],
    );
  }

  async apagadosEn(sucursalId: string): Promise<Set<string>> {
    const filas: Array<{ producto_id: string }> = await this.dataSource.query(
      `SELECT producto_id FROM inventario_stocks WHERE tenant_id = $1 AND sucursal_id = $2 AND se_vende = false`,
      [TenantContext.currentTenantId(), sucursalId],
    );
    return new Set(filas.map((f) => f.producto_id));
  }
}
