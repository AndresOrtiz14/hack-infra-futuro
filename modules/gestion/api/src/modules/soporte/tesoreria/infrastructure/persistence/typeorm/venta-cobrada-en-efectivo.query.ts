import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { VentaCobradaEnEfectivoPort } from '../../../application/ports/venta-cobrada-en-efectivo.port';

/** Un uuid escrito como tal: lo demás no es un id de venta, y castearlo daría un 500. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cumple `VentaCobradaEnEfectivoPort` con los cobros de tesorería (las tablas propias). */
@Injectable()
export class VentaCobradaEnEfectivoQuery implements VentaCobradaEnEfectivoPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async cobradaEnEfectivo(ventaId: string): Promise<boolean> {
    if (!UUID.test(ventaId)) return false;
    const filas: unknown[] = await this.dataSource.query(
      `SELECT 1
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
        WHERE c.tenant_id = $1 AND i.venta_id = $2::uuid AND c.estado = 'pagado' AND c.medio_pago = 'efectivo'
        LIMIT 1`,
      [TenantContext.currentTenantId(), ventaId],
    );
    return filas.length > 0;
  }
}
