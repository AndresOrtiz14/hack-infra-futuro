import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  finDelDia,
  finDelDiaDelNegocio,
  inicioDelDiaDelNegocio,
} from '@shared/domain/dia-del-negocio';

/**
 * A QUÉ HORA TERMINA EL DÍA DEL NEGOCIO ACTIVO, para los que convierten días
 * ('AAAA-MM-DD') en instantes: el Excel de ventas y "Lo que quedó". Ver
 * `@shared/domain/dia-del-negocio`.
 *
 * Una lectura por pedido: es una fila por negocio y se pide al bajar un
 * archivo, no en cada venta.
 */
@Injectable()
export class FinDelDiaDelNegocio {
  constructor(@Optional() private readonly dataSource?: DataSource) {}

  async hora(tenantId: string = TenantContext.currentTenantId()): Promise<string> {
    if (this.dataSource === undefined) return finDelDia(null);
    const filas: { hora: string | null }[] = await this.dataSource.query(
      `SELECT hora_fin_del_dia AS hora FROM tenancy_configuraciones WHERE tenant_id::text = $1::text`,
      [tenantId],
    );
    return finDelDia(filas[0]?.hora ?? null);
  }

  /** Del primer instante del día `desde` al último del día `hasta`, con el corte del negocio. */
  async limites(desde: string, hasta: string): Promise<{ desde: Date; hasta: Date }> {
    const hora = await this.hora();
    return { desde: inicioDelDiaDelNegocio(desde, hora), hasta: finDelDiaDelNegocio(hasta, hora) };
  }
}
