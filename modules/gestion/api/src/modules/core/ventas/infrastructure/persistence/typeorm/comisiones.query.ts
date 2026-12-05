import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

export interface ComisionDeVendedor {
  usuarioId: string | null;
  nombre: string;
  /** Lo que se COBRÓ en el período de las ventas que hizo esta persona. */
  cobrado: number;
  /** Su porcentaje, o `null` si no gana comisión. */
  porcentaje: number | null;
  /** Lo que le toca. 0 si no tiene porcentaje cargado. */
  comision: number;
}

/**
 * CUÁNTO LE TOCA A CADA UNO.
 *
 * SOBRE LO COBRADO Y NO SOBRE LO VENDIDO, que es toda la diferencia: en una
 * distribuidora la mitad de lo que sale del camión queda fiado, y pagar
 * comisión por una venta que todavía no se cobró es pagar dos veces cuando el
 * cliente no paga. El vendedor que sale a cobrar lo entiende igual de bien.
 *
 * Cuenta la plata que ENTRÓ en el período, imputada a las ventas de cada
 * persona: si vendió en marzo y cobró en abril, la comisión es de abril.
 */
@Injectable()
export class ComisionesQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async delPeriodo(desde: Date, hasta: Date): Promise<ComisionDeVendedor[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);

    const filas: Array<{
      usuarioId: string | null;
      nombre: string;
      cobrado: number;
      porcentaje: string | null;
    }> = await this.dataSource.query(
      `SELECT v.usuario_id AS "usuarioId",
              COALESCE(u.nombre, u.username, 'Sin vendedor') AS nombre,
              sum(i.monto)::int AS cobrado,
              max(u.comision_porcentaje) AS porcentaje
         FROM tesoreria_imputaciones_cobro i
         JOIN tesoreria_cobros c ON c.id = i.cobro_id
         JOIN comprobantes_venta v ON v.id = i.venta_id
         LEFT JOIN identidad_usuarios u ON u.id = v.usuario_id
        WHERE c.tenant_id = $1
          AND c.fecha >= $2 AND c.fecha <= $3
          AND c.estado = 'pagado'
          ${local !== null ? 'AND v.sucursal_id = $4' : ''}
        GROUP BY v.usuario_id, u.nombre, u.username
        ORDER BY cobrado DESC`,
      params,
    );

    return filas.map((f) => {
      const porcentaje = f.porcentaje === null ? null : Number(f.porcentaje);
      return {
        usuarioId: f.usuarioId,
        nombre: f.nombre,
        cobrado: Number(f.cobrado),
        porcentaje,
        // Sin porcentaje cargado la comisión es cero, no "no se sabe": el que
        // no tiene comisión pactada no gana comisión.
        comision: porcentaje === null ? 0 : Math.round((Number(f.cobrado) * porcentaje) / 100),
      };
    });
  }
}
