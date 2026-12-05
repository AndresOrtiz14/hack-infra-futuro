import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { StockDelLocal, StockDelLocalPort } from '../../application/ports/stock-del-local.port';

/**
 * Cumple `StockDelLocalPort` leyendo las fichas de stock de inventario, como
 * `IdentidadPersonasDelLocalAdapter`: una sola pregunta, de lectura.
 */
@Injectable()
export class InventarioStockDelLocalAdapter implements StockDelLocalPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async queQueda(sucursalId: string): Promise<StockDelLocal> {
    const [fila]: Array<{ productos: number; al_costo: string | null }> = await this.dataSource.query(
      `SELECT count(*)::int AS productos,
              round(sum(s.saldo_actual * p.costo) FILTER (WHERE p.costo IS NOT NULL)) AS al_costo
         FROM inventario_stocks s
         LEFT JOIN catalogo_productos p ON p.id = s.producto_id AND p.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1 AND s.sucursal_id = $2::uuid AND s.saldo_actual > 0`,
      [TenantContext.currentTenantId(), sucursalId],
    );
    return { productos: fila?.productos ?? 0, alCosto: fila?.al_costo == null ? null : Number(fila.al_costo) };
  }
}
