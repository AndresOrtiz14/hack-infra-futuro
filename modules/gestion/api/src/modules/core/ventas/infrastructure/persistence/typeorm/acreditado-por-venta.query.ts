import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * Cuánta plata se le devolvió a cada venta con notas de crédito.
 *
 * POR QUÉ HACE FALTA: hasta ahora la nota de crédito no dejaba ninguna marca en
 * la venta original. Devolvías $50.000 completos, le sacabas la plata del cajón,
 * y el Resumen seguía diciendo "Ventas de hoy $50.000": el gráfico igual de
 * alto y una ganancia que no existía. En Mis ventas la fila seguía verde y el
 * CSV la exportaba entera.
 *
 * Solo cuentan las notas EMITIDAS o CONGELADAS: un borrador no devolvió nada
 * todavía, y una anulada no devolvió nunca. En lote, no una consulta por venta.
 */
@Injectable()
export class AcreditadoPorVentaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `ventaId → pesos devueltos`. La venta sin devoluciones no aparece. */
  async porVenta(ventaIds: readonly string[]): Promise<Map<string, number>> {
    const unicos = [...new Set(ventaIds.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ comprobante_id: string; total: string }> = await this.dataSource.query(
      `SELECT nc.comprobante_id, COALESCE(SUM(
                CASE WHEN l.precio_unitario_bruto IS NOT NULL
                     THEN ROUND(l.precio_unitario_bruto * l.cantidad) - COALESCE(l.descuento, 0)
                     ELSE ROUND(l.precio_unitario * l.cantidad)
                END), 0) AS total
         FROM notas_credito nc
         JOIN lineas_venta l ON l.documento_id = nc.id AND l.documento_tipo = 'nota_credito'
        WHERE nc.tenant_id = $1
          AND nc.comprobante_id = ANY($2::uuid[])
          AND nc.estado IN ('emitida', 'congelada')
        GROUP BY nc.comprobante_id`,
      [tenantId, unicos],
    );
    return new Map(filas.map((f) => [f.comprobante_id, Number(f.total)]));
  }
}
