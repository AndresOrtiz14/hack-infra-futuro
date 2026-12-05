import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { LocalesQueVendenPort } from '../../../application/ports/locales-que-venden.port';

/**
 * Cumple `LocalesQueVendenPort` contando en la base: los locales abiertos del
 * negocio que tienen al menos un comprobante de venta (que no sea borrador)
 * desde la fecha pedida.
 *
 * Lee la tabla de ventas sin escribirla, igual que `ConsumoDelPlanQuery`: el
 * módulo dueño de cada tabla sigue siendo el único que la escribe.
 */
@Injectable()
export class LocalesQueVendenQuery extends LocalesQueVendenPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async contar(desde: Date): Promise<number> {
    const [fila]: Array<{ locales: number }> = await this.dataSource.query(
      `SELECT count(*)::int AS locales
         FROM tenancy_sucursales s
        WHERE s.tenant_id = $1::uuid
          AND s.activa
          AND EXISTS (
            SELECT 1 FROM comprobantes_venta v
             WHERE v.tenant_id = $1::uuid
               AND v.sucursal_id = s.id
               AND v.estado <> 'borrador'
               AND v.fecha >= $2
          )`,
      [TenantContext.currentTenantId(), desde],
    );
    return fila.locales;
  }
}
