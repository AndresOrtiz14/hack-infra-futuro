import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { LoQueApuntaALaFichaPort } from '../../../application/ports/lo-que-apunta-a-la-ficha.port';

/** Cumple `LoQueApuntaALaFichaPort` leyendo las promociones y los precios pactados. Solo lee. */
@Injectable()
export class LoQueApuntaALaFichaQuery implements LoQueApuntaALaFichaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async promocionesVigentes(productoId: string): Promise<string[]> {
    const filas: Array<{ nombre: string }> = await this.dataSource.query(
      `SELECT p.nombre
         FROM catalogo_promociones p
        WHERE p.tenant_id = $1 AND p.activa
          AND (p.hasta IS NULL OR p.hasta >= CURRENT_DATE)
          AND (p.producto_id = $2
               OR EXISTS (SELECT 1 FROM catalogo_promocion_items i WHERE i.promocion_id = p.id AND i.producto_id = $2))
        ORDER BY p.nombre`,
      [TenantContext.currentTenantId(), productoId],
    );
    return filas.map((f) => f.nombre);
  }

  async clientesConPrecioPactado(productoId: string): Promise<number> {
    const [fila]: Array<{ n: string }> = await this.dataSource.query(
      `SELECT COUNT(*) AS n FROM catalogo_precios_clientes WHERE tenant_id = $1 AND producto_id = $2`,
      [TenantContext.currentTenantId(), productoId],
    );
    return Number(fila?.n ?? 0);
  }
}
