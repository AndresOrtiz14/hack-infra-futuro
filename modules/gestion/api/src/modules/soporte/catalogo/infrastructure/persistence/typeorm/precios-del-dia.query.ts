import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

export interface PrecioDelDia {
  productoId: string;
  nombre: string;
  unidad: string;
  /** Para filtrar la planilla por estante ("Verduras", "Quesos"). `null` sin categoría. */
  categoria: string | null;
  precio: number;
  costo: number | null;
  /** El precio que tenía antes del último cambio, o `null` si nunca cambió. */
  precioAnterior: number | null;
  /** Cuándo fue ese último cambio. */
  cambiadoEl: string | null;
}

/**
 * Lo que el verdulero necesita en la mano para re-preciar a las 6 de la mañana.
 *
 * Trae el precio de hoy, el de antes del último cambio y el costo, todo junto:
 * sin el precio anterior no hay con qué comparar, y sin el costo no se sabe si
 * el precio nuevo deja algo.
 *
 * El último cambio sale de una subconsulta lateral y no de un `GROUP BY` sobre
 * todo el historial: el historial crece con cada cambio de cada producto, y
 * agrupar todo para quedarse con una fila por producto sería pagar por leer
 * años de datos que no se van a mostrar.
 */
@Injectable()
export class PreciosDelDiaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(): Promise<PrecioDelDia[]> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.query(
      `SELECT p.id AS "productoId",
              p.nombre,
              p.unidad,
              p.categoria,
              p.precio,
              p.costo,
              h."precio_anterior" AS "precioAnterior",
              to_char(h."fecha" AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD"T"HH24:MI:SS') AS "cambiadoEl"
         FROM catalogo_productos p
         LEFT JOIN LATERAL (
           SELECT "precio_anterior", "fecha"
             FROM catalogo_historial_precios
            WHERE "tenant_id" = p."tenant_id" AND "producto_id" = p."id"
            ORDER BY "fecha" DESC
            LIMIT 1
         ) h ON true
        WHERE p.tenant_id = $1::uuid
          AND p.activo
        ORDER BY p.nombre`,
      [tenantId],
    );
  }
}
