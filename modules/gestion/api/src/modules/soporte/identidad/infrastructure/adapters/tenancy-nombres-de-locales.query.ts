import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { NombresDeLocalesPort } from '../../application/ports/nombres-de-locales.port';

/**
 * Cumple `NombresDeLocalesPort` leyendo la tabla de locales de `tenancy` sin
 * escribirla, igual que `LocalesQueVendenQuery`: el dueño de la tabla sigue
 * siendo el único que la escribe. En lote, porque una página de la bitácora
 * trae muchas filas y preguntar por cada una sería una consulta por renglón.
 */
@Injectable()
export class TenancyNombresDeLocalesQuery extends NombresDeLocalesPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async nombresDe(ids: readonly string[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const filas: Array<{ id: string; nombre: string }> = await this.dataSource.query(
      `SELECT id, nombre FROM tenancy_sucursales WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [TenantContext.currentTenantId(), unicos],
    );
    return new Map(filas.map((f) => [f.id, f.nombre]));
  }
}
