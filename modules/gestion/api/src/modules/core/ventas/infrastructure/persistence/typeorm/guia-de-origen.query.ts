import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { GuiaDeOrigen, GuiaDeOrigenPort } from '../../../application/ports/guia-de-origen.port';

/**
 * Cumple `GuiaDeOrigenPort` leyendo las tablas, como el resto de las consultas
 * de ventas que cruzan con clientes o tesorería. No pasa por el módulo de
 * despacho porque despacho ya importa ventas, y al revés sería un ciclo.
 */
@Injectable()
export class GuiaDeOrigenQuery implements GuiaDeOrigenPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async buscar(remitoId: string): Promise<GuiaDeOrigen | null> {
    const filas: Array<{ id: string; cliente_id: string; estado: string }> = await this.dataSource.query(
      `SELECT id, cliente_id, estado FROM despacho_remitos WHERE id = $1 AND tenant_id = $2`,
      [remitoId, TenantContext.currentTenantId()],
    );
    if (filas.length === 0) return null;
    const renglones: Array<{ producto_id: string | null; cantidad: string; precio_unitario: number | null }> =
      await this.dataSource.query(
        `SELECT producto_id, cantidad, precio_unitario FROM despacho_remitos_lineas WHERE remito_id = $1`,
        [remitoId],
      );
    return {
      id: filas[0].id,
      clienteId: filas[0].cliente_id,
      estado: filas[0].estado,
      renglones: renglones.map((r) => ({
        productoId: r.producto_id,
        cantidad: Number(r.cantidad),
        precioUnitarioBruto: r.precio_unitario === null ? null : Number(r.precio_unitario),
      })),
    };
  }

  async ventaQueYaLaFactura(remitoId: string): Promise<string | null> {
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM comprobantes_venta
        WHERE remito_origen_id = $1 AND tenant_id = $2 AND estado IN ('borrador', 'emitida', 'congelada')
        ORDER BY fecha
        LIMIT 1`,
      [remitoId, TenantContext.currentTenantId()],
    );
    return filas[0]?.id ?? null;
  }
}
