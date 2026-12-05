import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

export interface ProduccionDeTanda {
  /**
   * Identifica la horneada: el id de la carga (la clave que mandó la pantalla,
   * o el uuid del servidor). En movimientos viejos es la fecha al minuto, que
   * era la referencia de antes; para mostrar CUÁNDO fue, está `primerMovimiento`.
   */
  marca: string;
  /** El nombre que le puso el panadero, o `null` si no le puso ninguno. */
  nombre: string | null;
  primerMovimiento: string;
  /** Cuántos productos distintos salieron en esa horneada. */
  productos: number;
  /** Cuántas unidades en total. */
  producido: number;
}

export interface ProduccionDeProducto {
  productoId: string;
  nombre: string;
  unidad: string;
  producido: number;
  vendido: number;
  perdido: number;
  /** Lo que quedó en el mostrador al cerrar. */
  enStock: number;
}

/**
 * El cierre del día del panadero: produje, vendí, tiré.
 *
 * ES LA PREGUNTA que este módulo existe para contestar, y es distinta de la del
 * reporte de ventas: no se trata de cuánta plata entró, sino de si lo que se
 * amasó a las cinco de la mañana tenía sentido. Producir 100 y tirar 30 dos
 * semanas seguidas es la señal de que hay que amasar 80.
 *
 * Las tres cantidades salen del MISMO kardex, separadas por motivo — que es
 * exactamente para lo que `produccion` y `merma` son motivos propios y no
 * `compra` y `ajuste_manual`. Con los motivos genéricos esta consulta sería
 * imposible de escribir.
 *
 * Respeta el local activo: una panadería con dos locales amasa en cada uno.
 */
@Injectable()
export class ProduccionDelDiaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async delDia(desde: Date, hasta: Date): Promise<ProduccionDeProducto[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    const filtroLocal = local !== null ? 'AND m.sucursal_id = $4' : '';

    return this.dataSource.query(
      // Se parte de los productos que TUVIERON movimiento en el período, no de
      // todo el catálogo: al panadero le importa el pan que hizo hoy, no los
      // doscientos artículos que no tocó.
      //
      // VENDIDO ES LO QUE SALIÓ VENDIDO, MENOS LO QUE VOLVIÓ (29-11-2026). Lo
      // que sale con guía de despacho baja con motivo `remito`, no `venta`: la
      // panadería que reparte 160 de 200 con guía veía "vendí 40" y los otros
      // 160 no aparecían en ningún lado. Y lo devuelto (la nota de crédito, la
      // venta anulada, lo que volvió en el camión o la guía anulada) se resta:
      // ya no está vendido.
      `WITH movidos AS (
         SELECT m.producto_id,
                sum(CASE WHEN m.motivo = 'produccion' THEN m.cantidad ELSE 0 END) AS producido,
                sum(CASE WHEN m.motivo IN ('venta', 'remito') THEN m.cantidad
                         WHEN m.motivo IN ('anulacion_venta', 'anulacion_remito') THEN -m.cantidad
                         ELSE 0 END) AS vendido,
                sum(CASE WHEN m.motivo = 'merma' THEN m.cantidad ELSE 0 END) AS perdido
           FROM inventario_movimientos m
          WHERE m.tenant_id = $1
            AND m.motivo IN ('produccion', 'venta', 'remito', 'anulacion_venta', 'anulacion_remito', 'merma')
            AND m.fecha >= $2 AND m.fecha <= $3
            ${filtroLocal}
          GROUP BY m.producto_id
       )
       SELECT mv.producto_id AS "productoId",
              COALESCE(p.nombre, 'Producto dado de baja') AS nombre,
              COALESCE(p.unidad, '') AS unidad,
              mv.producido::float AS producido,
              mv.vendido::float AS vendido,
              mv.perdido::float AS perdido,
              COALESCE(s.saldo_actual, 0)::float AS "enStock"
         FROM movidos mv
         LEFT JOIN catalogo_productos p ON p.id = mv.producto_id AND p.tenant_id = $1
         LEFT JOIN inventario_stocks s
                ON s.producto_id = mv.producto_id
               AND s.tenant_id = $1
               ${local !== null ? 'AND s.sucursal_id = $4' : ''}
        WHERE mv.producido > 0 OR mv.perdido > 0
        ORDER BY mv.producido DESC, nombre`,
      params,
    );
  }

  /**
   * LAS HORNEADAS DEL DÍA, una por una.
   *
   * El panadero no hace una producción al día: hace la de las cinco, la de las
   * ocho y la del mediodía. Juntas en un solo número no dejan ver que la
   * tercera se queda siempre sin vender y que conviene hacerla más chica.
   *
   * La horneada sale de la referencia del movimiento, que la producción arma
   * como `produccion:{idDeCarga}:{tanda}:{producto}` (antes el id de carga era
   * la fecha al minuto: esas referencias viejas siguen agrupando igual, por
   * posición). Los movimientos sin referencia se agrupan aparte, como "sin
   * tanda": esconderlos haría que los totales no sumaran lo mismo que la vista
   * del día.
   */
  async porTanda(desde: Date, hasta: Date): Promise<ProduccionDeTanda[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);

    return this.dataSource.query(
      `SELECT COALESCE(NULLIF(split_part(m.referencia_id, ':', 2), ''), 'sin-tanda') AS marca,
              NULLIF(split_part(m.referencia_id, ':', 3), '') AS nombre,
              min(m.fecha) AS "primerMovimiento",
              count(DISTINCT m.producto_id)::int AS productos,
              sum(m.cantidad)::float AS producido
         FROM inventario_movimientos m
        WHERE m.tenant_id = $1
          AND m.motivo = 'produccion'
          AND m.fecha >= $2 AND m.fecha <= $3
          ${local !== null ? 'AND m.sucursal_id = $4' : ''}
        GROUP BY 1, 2
        ORDER BY "primerMovimiento" ASC`,
      params,
    );
  }
}
