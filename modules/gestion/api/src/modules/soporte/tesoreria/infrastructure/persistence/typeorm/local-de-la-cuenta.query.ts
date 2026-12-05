import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

/**
 * De qué local es una cuenta, mirada desde el local donde está la sesión.
 *
 * Con la misma frontera que `TypeOrmCuentaRepository`: parado en un local se
 * ven las cuentas de ese local y las del negocio; la caja de otro local no
 * existe. En "Todos los locales" se ven todas. Lo usa compras para decidir de
 * qué local es un gasto (`LocalDeLaCuentaPort`).
 *
 * Es una consulta aparte y no un método del repositorio porque el agregado
 * `Cuenta` no lleva su local (solo sabe si es "del local" o "del negocio").
 */
@Injectable()
export class LocalDeLaCuentaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `null` si la cuenta no existe o es la caja de otro local. */
  async localDe(cuentaId: string): Promise<{ sucursalId: string | null } | null> {
    const filas: Array<{ sucursal_id: string | null }> = await this.dataSource.query(
      `SELECT sucursal_id FROM tesoreria_cajas
        WHERE id = $1 AND tenant_id = $2
          AND ($3::uuid IS NULL OR sucursal_id = $3::uuid OR sucursal_id IS NULL)`,
      [cuentaId, TenantContext.currentTenantId(), SucursalContext.filtro()],
    );
    return filas.length === 0 ? null : { sucursalId: filas[0].sucursal_id };
  }

  /**
   * `cuentaId → sucursalId` (`null` = del negocio) de las cuentas que se le
   * pasan, sin la frontera de local: lo usa el listado de cuentas, que ya viene
   * recortado. En "Todos los locales" es lo que deja decir de qué local es cada
   * caja, que suelen llamarse todas "Caja".
   */
  async localesDe(cuentaIds: readonly string[]): Promise<Map<string, string | null>> {
    const unicos = [...new Set(cuentaIds.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const filas: Array<{ id: string; sucursal_id: string | null }> = await this.dataSource.query(
      `SELECT id, sucursal_id FROM tesoreria_cajas WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [TenantContext.currentTenantId(), unicos],
    );
    return new Map(filas.map((f) => [f.id, f.sucursal_id]));
  }
}
