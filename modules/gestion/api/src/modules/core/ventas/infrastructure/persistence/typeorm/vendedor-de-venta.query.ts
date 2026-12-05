import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * Quién hizo cada venta, leído de la propia tabla de comprobantes.
 *
 * El `usuario_id` lo estampa el mapper desde `UsuarioContext` (ver
 * `ventas-orm.mapper.ts`) y NO vive en el agregado: es trazabilidad de
 * infraestructura, no una regla del negocio. Por eso el DTO no lo puede sacar
 * del comprobante y hace falta esta consulta.
 *
 * Devuelve `ventaId → usuarioId`. Traducir el id a un nombre es de identidad.
 */
@Injectable()
export class VendedorDeVentaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async usuariosDe(ventaIds: readonly string[]): Promise<Map<string, string>> {
    const unicos = [...new Set(ventaIds.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ id: string; usuario_id: string | null }> = await this.dataSource.query(
      `SELECT id, usuario_id FROM comprobantes_venta
        WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND usuario_id IS NOT NULL`,
      [tenantId, unicos],
    );
    return new Map(filas.map((f) => [f.id, f.usuario_id as string]));
  }
}
