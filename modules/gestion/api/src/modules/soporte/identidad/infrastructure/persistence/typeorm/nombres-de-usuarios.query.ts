import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * Nombre de usuario por id, en UNA consulta para muchos ids.
 *
 * Es de lectura y de infraestructura: no rehidrata el agregado `Usuario` ni pasa
 * por `AdminGuard`. Existe porque otras pantallas necesitan mostrar "quién hizo
 * esto" sin poder llamar a `GET /usuarios`, que es solo para administradores —
 * un cajero mirando sus ventas tiene que poder ver el nombre igual.
 *
 * En lote y no de a uno a propósito: el listado de ventas trae muchas filas y
 * preguntar por cada una sería una consulta por renglón.
 */
@Injectable()
export class NombresDeUsuariosQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async nombresDe(ids: readonly string[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ id: string; username: string }> = await this.dataSource.query(
      `SELECT id, username FROM identidad_usuarios WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, unicos],
    );
    return new Map(filas.map((f) => [f.id, f.username]));
  }
}
