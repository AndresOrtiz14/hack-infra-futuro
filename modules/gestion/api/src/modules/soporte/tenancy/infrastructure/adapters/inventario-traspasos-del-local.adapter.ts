import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TraspasoEnCamino, TraspasosDelLocalPort } from '../../application/ports/traspasos-del-local.port';

/**
 * Cumple `TraspasosDelLocalPort` leyendo los traspasos de inventario, como
 * `InventarioStockDelLocalAdapter`: una sola pregunta, de lectura.
 */
@Injectable()
export class InventarioTraspasosDelLocalAdapter implements TraspasosDelLocalPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async enCamino(sucursalId: string): Promise<TraspasoEnCamino[]> {
    return this.enviados(sucursalId);
  }

  /** La misma consulta del cierre del local, sin quedarse con un local. */
  async enCaminoDelNegocio(): Promise<TraspasoEnCamino[]> {
    return this.enviados(null);
  }

  private async enviados(sucursalId: string | null): Promise<TraspasoEnCamino[]> {
    return this.dataSource.query(
      `SELECT t.numero, so.nombre AS origen, sd.nombre AS destino
         FROM inventario_traspasos t
         LEFT JOIN tenancy_sucursales so ON so.id = t.origen_id AND so.tenant_id = t.tenant_id
         LEFT JOIN tenancy_sucursales sd ON sd.id = t.destino_id AND sd.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1 AND t.estado = 'enviado'
          AND ($2::uuid IS NULL OR t.origen_id = $2::uuid OR t.destino_id = $2::uuid)
        ORDER BY t.numero`,
      [TenantContext.currentTenantId(), sucursalId],
    );
  }
}
