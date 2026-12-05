import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/** La compra que movió el costo, si se sabe. */
export interface CompraDelCambio {
  id: string;
  /** El folio del papel del proveedor, o `null` (la compra de la feria no tiene). */
  numero: string | null;
  /** 'factura', 'boleta', 'sin_documento' o el de la nota de crédito. */
  tipoDocumento: string;
  /** 'YYYY-MM-DD'. */
  fecha: string;
  proveedor: string | null;
}

export interface CambioDeCosto {
  /** Cuándo cambió (ISO). */
  fecha: string;
  /** `null` si el producto no tenía costo: fue la primera vez. */
  antes: number | null;
  despues: number;
  /** 'manual', 'compra', 'importacion', 'anulacion', 'receta', 'nota_credito' o 'juntar'. */
  origen: string;
  compra: CompraDelCambio | null;
}

/** Cuántos cambios trae, si no se pide otra cosa: la ficha muestra los últimos. */
export const CAMBIOS_DE_COSTO_POR_DEFECTO = 30;
const CAMBIOS_DE_COSTO_MAXIMO = 200;

/**
 * DE DÓNDE SALIÓ EL COSTO DE HOY (revisión del 28-11-2026, #115).
 *
 * El historial se escribe desde que una compra recalcula el costo sola
 * (`catalogo_historial_costos`), pero nadie lo podía ver: el dueño que abría la
 * ficha y encontraba $850 donde había puesto $800 no tenía cómo saber que "subió
 * por la factura del martes".
 *
 * Del más nuevo al más viejo. Los renglones `sin_cambio` no van: son la marca
 * de que una compra ya se ponderó con el mismo número, no un cambio. La compra
 * sale de la referencia del renglón (`compra:{factura}:{renglón}`, también la
 * nota de crédito y la anulación), que lleva el id de la factura; se junta solo
 * con facturas y proveedores del mismo negocio.
 */
@Injectable()
export class HistorialDeCostosQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async delProducto(productoId: string, limite = CAMBIOS_DE_COSTO_POR_DEFECTO): Promise<CambioDeCosto[]> {
    const cuantos = Math.min(Math.max(Math.trunc(limite) || CAMBIOS_DE_COSTO_POR_DEFECTO, 1), CAMBIOS_DE_COSTO_MAXIMO);
    const filas: Array<{
      fecha: Date;
      antes: number | null;
      despues: number;
      origen: string;
      compraId: string | null;
      numero: string | null;
      tipoDocumento: string | null;
      compraFecha: string | null;
      proveedor: string | null;
    }> = await this.dataSource.query(
      `SELECT h.fecha,
              h.costo_anterior AS antes,
              h.costo_nuevo AS despues,
              h.origen,
              f.id AS "compraId",
              f.numero_documento AS numero,
              f.tipo_documento AS "tipoDocumento",
              to_char(f.fecha, 'YYYY-MM-DD') AS "compraFecha",
              pr.nombre AS proveedor
         FROM catalogo_historial_costos h
         LEFT JOIN compras_facturas f
                ON f.tenant_id = h.tenant_id
               AND f.id::text = substring(h.referencia_id from '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}')
         LEFT JOIN compras_proveedores pr ON pr.id = f.proveedor_id AND pr.tenant_id = f.tenant_id
        WHERE h.tenant_id = $1
          AND h.producto_id = $2
          AND h.sin_cambio = false
        ORDER BY h.fecha DESC
        LIMIT $3`,
      [TenantContext.currentTenantId(), productoId, cuantos],
    );
    return filas.map((f) => ({
      fecha: new Date(f.fecha).toISOString(),
      antes: f.antes === null ? null : Number(f.antes),
      despues: Number(f.despues),
      origen: f.origen,
      compra:
        f.compraId === null
          ? null
          : {
              id: f.compraId,
              numero: f.numero,
              tipoDocumento: f.tipoDocumento ?? 'factura',
              fecha: f.compraFecha ?? '',
              proveedor: f.proveedor,
            },
    }));
  }
}
