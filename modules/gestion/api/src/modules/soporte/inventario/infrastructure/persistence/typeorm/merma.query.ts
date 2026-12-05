import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

export interface MermaPorProducto {
  productoId: string;
  nombre: string;
  cantidad: number;
  /** Lo que costó comprar lo que se perdió, o `null` si el producto no tiene costo cargado. */
  costo: number | null;
}

export interface ResumenMerma {
  /** Total perdido en el período, al costo. Solo suma lo que tiene costo cargado. */
  costoTotal: number;
  /** Cuántos productos distintos se perdieron. */
  productos: number;
  detalle: MermaPorProducto[];
}

/**
 * Cuánto se perdió, y cuánta plata era.
 *
 * ES LA PREGUNTA DEL NEGOCIO que este módulo existe para responder: el panadero
 * y el verdulero saben que tiran producto todos los días, pero no cuánto les
 * cuesta al mes. Sin ese número no hay forma de decidir cuánto producir ni
 * cuánto pedir.
 *
 * El costo sale del catálogo (el costo ACTUAL del producto), igual que en el
 * reporte de márgenes y con la misma advertencia: sirve para comparar, no para
 * contabilidad. Los productos sin costo cargado se muestran igual con su
 * cantidad, y su plata queda fuera del total en vez de contarse como cero —
 * decir "perdiste $0" cuando no se sabe es peor que no decir nada.
 */
@Injectable()
export class MermaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async resumen(desde: Date, hasta: Date): Promise<ResumenMerma> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);

    const detalle: MermaPorProducto[] = await this.dataSource.query(
      // `cantidad` se guarda SIN signo y el sentido lo lleva `tipo`; igual se
      // usa `abs` por si algún movimiento viejo quedó en negativo, para no
      // mostrar "perdí -12 kilos".
      `SELECT m.producto_id AS "productoId",
              COALESCE(p.nombre, 'Producto dado de baja') AS nombre,
              abs(sum(m.cantidad))::float AS cantidad,
              CASE WHEN p.costo IS NULL THEN NULL
                   ELSE abs(sum(m.cantidad) * p.costo)::int END AS costo
         FROM inventario_movimientos m
         -- Solo productos del MISMO negocio: un id ajeno no trae nombre ni costo.
         LEFT JOIN catalogo_productos p ON p.id = m.producto_id AND p.tenant_id = m.tenant_id
        WHERE m.tenant_id = $1
          AND m.motivo = 'merma'
          AND m.fecha >= $2 AND m.fecha <= $3
          ${local !== null ? 'AND m.sucursal_id = $4' : ''}
        GROUP BY m.producto_id, p.nombre, p.costo
        ORDER BY costo DESC NULLS LAST`,
      params,
    );

    return {
      costoTotal: detalle.reduce((suma, fila) => suma + (fila.costo ?? 0), 0),
      productos: detalle.length,
      detalle,
    };
  }
}
