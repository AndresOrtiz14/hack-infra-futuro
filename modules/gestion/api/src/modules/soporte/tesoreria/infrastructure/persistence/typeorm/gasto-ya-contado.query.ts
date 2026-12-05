import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * ¿El descuento de este gasto en una caja ya quedó dentro de un cierre?
 *
 * Mira el movimiento del gasto (`gasto:{id}`) y si después de él la caja se
 * cerró contando. Un gasto pagado del banco, o que nunca bajó de una caja,
 * contesta que no. Lo usa compras (`CierreDelGastoPort`) para pedir la clave
 * de un administrador al anular un gasto de hoy cuyo turno ya se cerró; se
 * registra en compras como `LocalDeLaCuentaQuery`, sin importar el módulo.
 */
@Injectable()
export class GastoYaContadoQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async yaSeContoEnUnCierre(gastoId: string): Promise<boolean> {
    const filas: unknown[] = await this.dataSource.query(
      `SELECT 1
         FROM tesoreria_movimientos_caja m
         JOIN tesoreria_cierres_caja t
           ON t.tenant_id = m.tenant_id AND t.cuenta_id = m.cuenta_id
        WHERE m.tenant_id = $1
          AND m.referencia_id = $2
          AND t.estado = 'cerrado'
          AND COALESCE(t.cerrado_en, t.fecha) > m.fecha
        LIMIT 1`,
      [TenantContext.currentTenantId(), `gasto:${gastoId}`],
    );
    return filas.length > 0;
  }
}
