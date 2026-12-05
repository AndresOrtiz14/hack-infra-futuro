import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  CobroDeLaVenta,
  DevolucionDeLaVenta,
  VentaDevueltaPort,
} from '../../../application/ports/venta-devuelta.port';
import { CodigoMedioPago } from '../../../domain/value-objects/medio-pago.vo';

/**
 * El local y los cobros de una venta que se devuelve, leídos por SQL.
 *
 * La venta se lee de `comprobantes_venta` igual que el arqueo lee las ventas del
 * día: tesorería no importa el módulo de ventas, solo lee su tabla. Los cobros
 * salen de las imputaciones, porque un cobro puede cubrir varias ventas y el
 * movimiento de caja referencia el cobro, no la venta.
 */
@Injectable()
export class VentaDevueltaQuery implements VentaDevueltaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async localDe(ventaId: string): Promise<string | null> {
    const filas: Array<{ sucursal_id: string | null }> = await this.dataSource.query(
      // `$2::uuid` explícito: `id` es uuid y el parámetro llega como texto.
      `SELECT sucursal_id FROM comprobantes_venta WHERE tenant_id = $1 AND id = $2::uuid`,
      [TenantContext.currentTenantId(), ventaId],
    );
    return filas[0]?.sucursal_id ?? null;
  }

  async cobrosDe(ventaId: string): Promise<CobroDeLaVenta[]> {
    // Solo `pagado`: un cobro en borrador no movió plata y uno anulado ya la
    // devolvió por su lado.
    const filas: Array<{ cuenta_destino_id: string; medio_pago: string; monto: string }> = await this.dataSource.query(
      `SELECT c.cuenta_destino_id, c.medio_pago, i.monto
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
        WHERE c.tenant_id = $1 AND i.venta_id = $2::uuid AND c.estado = 'pagado'
        ORDER BY COALESCE(c.fecha_pago, c.fecha) ASC, c.id ASC`,
      [TenantContext.currentTenantId(), ventaId],
    );
    return filas.map((fila) => ({
      cuentaId: fila.cuenta_destino_id,
      medio: fila.medio_pago as CodigoMedioPago,
      monto: Number(fila.monto),
    }));
  }

  async devolucionesDe(ventaId: string): Promise<DevolucionDeLaVenta[]> {
    // Las salidas de caja de sus notas de crédito y de su anulación. La nota
    // se cruza por su tabla (`notas_credito.comprobante_id`): el movimiento
    // solo dice de qué nota es, no de qué venta.
    const filas: Array<{ referencia_id: string; medio_pago: string | null; monto: string }> = await this.dataSource.query(
      `SELECT m.referencia_id, m.medio_pago, -SUM(m.delta) AS monto
         FROM tesoreria_movimientos_caja m
        WHERE m.tenant_id = $1
          AND m.delta < 0
          AND (m.referencia_id = $3
               OR m.referencia_id IN (
                 SELECT 'nota-credito:' || n.id::text
                   FROM notas_credito n
                  WHERE n.tenant_id = $1 AND n.comprobante_id = $2::uuid))
        GROUP BY m.referencia_id, m.medio_pago`,
      [TenantContext.currentTenantId(), ventaId, `anulacion-venta:${ventaId}`],
    );
    return filas.map((fila) => ({
      referenciaId: fila.referencia_id,
      medio: (fila.medio_pago as CodigoMedioPago | null) ?? null,
      monto: Number(fila.monto),
    }));
  }

  async notasDe(ventaId: string): Promise<string[]> {
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT n.id::text AS id FROM notas_credito n WHERE n.tenant_id = $1 AND n.comprobante_id = $2::uuid`,
      [TenantContext.currentTenantId(), ventaId],
    );
    return filas.map((fila) => fila.id);
  }
}
