import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import { brutoDeLinea, COLUMNAS_DE_LINEA, netoDeLinea, TOTAL_DEL_DOCUMENTO } from '@shared/infrastructure/persistence/sql/totales-de-linea.sql';

/** Un folio que se anuló en el período (ver `DocumentosDelPeriodoQuery.foliosAnulados`). */
export interface FolioAnuladoDelPeriodo {
  /** 'AAAA-MM-DD'. */
  dia: string;
  tipoDte: number;
  folio: number;
  motivo: string;
  folioNuevo: number | null;
}

/** Una venta del período, con todo lo que el dueño quiere ver en la planilla. */
export interface DocumentoDelPeriodo {
  /** 'AAAA-MM-DD' y 'HH:MI', en hora de Chile. */
  dia: string;
  hora: string;
  tipoDocumento: 'boleta' | 'factura' | 'ticket';
  /** El folio del SII si lo tiene; si no, el número interno. */
  folio: number | null;
  correlativo: number | null;
  estado: string;
  cliente: string | null;
  vendedor: string;
  local: string | null;
  neto: number;
  iva: number;
  total: number;
  /** El medio con que entró la plata (el del cobro pagado más reciente), o `null` si no se cobró. */
  medio: string | null;
}

/**
 * LAS VENTAS DEL PERÍODO, UNA POR UNA, Y LO COBRADO POR MEDIO (19-10-2026),
 * para el Excel de ventas. Es una consulta de LECTURA, como las de Reportes:
 * los totales salen de `totales-de-linea.sql`, la misma cuenta del dominio que
 * usan Reportes, Caja y el libro, así la planilla dice lo mismo que la
 * pantalla.
 *
 * Respeta el local activo igual que el resto (`SucursalContext.filtro()`): en
 * un local, las suyas; en el consolidado, las del negocio entero.
 */
@Injectable()
export class DocumentosDelPeriodoQuery {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  /**
   * Todas las ventas que tomaron número en el período, también las anuladas
   * (con su estado: el dueño las quiere ver, no que desaparezcan). Un borrador
   * descartado nunca fue una venta y no aparece.
   */
  async documentos(desde: Date, hasta: Date): Promise<DocumentoDelPeriodo[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id, c.fecha, c.tipo_documento, COALESCE(c.folio, dt.folio) AS folio, c.correlativo, c.estado,
                c.receptor, c.usuario_id, c.sucursal_id,
                ${COLUMNAS_DE_LINEA('l')}
           FROM comprobantes_venta c
           JOIN lineas_venta l ON l.documento_id = c.id AND l.documento_tipo = 'comprobante'
           LEFT JOIN documentos_tributarios dt ON dt.tenant_id = c.tenant_id AND dt.documento_origen_id = c.id
          WHERE c.tenant_id = $1
            AND (c.correlativo IS NOT NULL OR c.folio IS NOT NULL)
            AND c.fecha >= $2 AND c.fecha <= $3
            ${local !== null ? 'AND c.sucursal_id = $4' : ''}
       ),
       documentos AS (
         SELECT id, fecha, tipo_documento, folio, correlativo, estado, receptor, usuario_id, sucursal_id,
                COALESCE(sum(neto_de_linea), 0)::int AS neto,
                ${TOTAL_DEL_DOCUMENTO}::int AS total
           FROM lineas
          GROUP BY id, fecha, tipo_documento, folio, correlativo, estado, receptor, usuario_id, sucursal_id
       )
       SELECT to_char(d.fecha AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS dia,
              to_char(d.fecha AT TIME ZONE 'America/Santiago', 'HH24:MI') AS hora,
              d.tipo_documento AS "tipoDocumento",
              d.folio,
              d.correlativo,
              d.estado,
              NULLIF(d.receptor->>'razonSocial', '') AS cliente,
              COALESCE(u.nombre, u.username, 'Sin vendedor') AS vendedor,
              s.nombre AS local,
              d.neto,
              (d.total - d.neto)::int AS iva,
              d.total,
              (SELECT co.medio_pago
                 FROM tesoreria_cobros co
                 JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = co.id
                WHERE co.tenant_id = $1 AND i.venta_id = d.id AND co.estado = 'pagado'
                ORDER BY co.fecha DESC
                LIMIT 1) AS medio
         FROM documentos d
         LEFT JOIN identidad_usuarios u ON u.id = d.usuario_id
         LEFT JOIN tenancy_sucursales s ON s.id = d.sucursal_id
        ORDER BY d.fecha, d.correlativo`,
      params,
    );
  }

  /**
   * LO COBRADO POR CADA MEDIO, de las ventas válidas del período: lo imputado
   * a esas ventas por cobros pagados. Una venta a crédito que nadie pagó no
   * suma en ningún medio.
   */
  async porMedio(desde: Date, hasta: Date): Promise<Array<{ medio: string; monto: number; ventas: number }>> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `SELECT co.medio_pago AS medio,
              COALESCE(sum(i.monto), 0)::int AS monto,
              count(DISTINCT c.id)::int AS ventas
         FROM comprobantes_venta c
         JOIN tesoreria_imputaciones_cobro i ON i.venta_id = c.id
         JOIN tesoreria_cobros co ON co.id = i.cobro_id AND co.tenant_id = $1 AND co.estado = 'pagado'
        WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
          AND c.fecha >= $2 AND c.fecha <= $3
          ${local !== null ? 'AND c.sucursal_id = $4' : ''}
        GROUP BY co.medio_pago
        ORDER BY monto DESC`,
      params,
    );
  }

  /**
   * CADA PRODUCTO VENDIDO, con lo vendido (bruto), su neto con el IVA que llevó
   * cada línea el día que salió, y su costo: el que se congeló en la línea, o el
   * de hoy en las ventas de antes de agosto de 2026 (como Reportes). `costo` es
   * `null` si ninguna línea tiene costo.
   */
  async productos(desde: Date, hasta: Date): Promise<Array<{ descripcion: string; cantidad: number; vendido: number; neto: number; costo: number | null }>> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      // Menos lo devuelto de esas ventas con nota de crédito (28-11-2026), igual
      // que "Lo más vendido" en Reportes: el archivo dice lo mismo que la pantalla.
      `SELECT min(l.descripcion) AS descripcion,
              sum(l.signo * l.cantidad)::float AS cantidad,
              sum(l.signo * ${brutoDeLinea('l')})::int AS vendido,
              sum(l.signo * ${netoDeLinea('l')})::int AS neto,
              CASE WHEN bool_and(COALESCE(l.costo_unitario, p.costo) IS NULL) THEN NULL
                   ELSE sum(l.signo * COALESCE(l.costo_unitario, p.costo, 0) * l.cantidad)::int END AS costo
         FROM comprobantes_venta c
         JOIN LATERAL (
           SELECT lv.*, 1 AS signo
             FROM lineas_venta lv
            WHERE lv.documento_id = c.id AND lv.documento_tipo = 'comprobante'
           UNION ALL
           SELECT lv.*, -1 AS signo
             FROM notas_credito nc
             JOIN lineas_venta lv ON lv.documento_id = nc.id AND lv.documento_tipo = 'nota_credito'
            WHERE nc.comprobante_id = c.id AND nc.estado IN ('emitida', 'congelada')
         ) l ON true
         LEFT JOIN catalogo_productos p ON p.id = l.producto_id
        WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
          AND c.fecha >= $2 AND c.fecha <= $3
          ${local !== null ? 'AND c.sucursal_id = $4' : ''}
        GROUP BY l.producto_id, CASE WHEN l.producto_id IS NULL THEN l.descripcion ELSE NULL END
       HAVING sum(l.signo * l.cantidad) <> 0
        ORDER BY vendido DESC`,
      params,
    );
  }

  /**
   * LOS FOLIOS ANULADOS DEL PERÍODO, por el día en que se anularon: los que
   * quemó una boleta que se volvió a mandar con folio nuevo, o los que se
   * anularon a mano. El SII los pide declarados y el contador los busca para
   * explicar los saltos de numeración. Son del RUT, no de un local: van
   * siempre todos. `folioNuevo` es el que tiene ahora el documento, si lo hay.
   */
  async foliosAnulados(desdeDia: string, hastaDia: string): Promise<FolioAnuladoDelPeriodo[]> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.query(
      `SELECT dia, "tipoDte", folio, motivo, "folioNuevo" FROM (
         -- Una vez por folio (hallazgo R2.9, 02-12-2026): el viejo sin
         -- ambiente y el del ambiente activo pueden ser el mismo número, y
         -- salían las dos filas. Gana el que sabe su ambiente.
         SELECT DISTINCT ON (fa.tipo_dte, fa.folio)
                to_char(fa.dia, 'YYYY-MM-DD') AS dia,
                fa.tipo_dte AS "tipoDte",
                fa.folio,
                fa.motivo,
                dt.folio AS "folioNuevo"
           FROM fiscal_folios_anulados fa
           LEFT JOIN documentos_tributarios dt ON dt.id = fa.dte_id AND dt.tenant_id = fa.tenant_id
          WHERE fa.tenant_id = $1 AND fa.dia >= $2::date AND fa.dia <= $3::date
            -- Solo los del SII en que se emite: el folio quemado en el otro
            -- ambiente no es un salto de esta numeración. Cada anulado guarda
            -- su ambiente (RN-33), también el de una caja perdida. El viejo cuyo
            -- ambiente no se supo queda NULL y entra, igual que el documento sin
            -- ambiente (R1.8, 02-12-2026): un folio de pruebas de más en el
            -- Excel se explica, uno de producción de menos es un salto.
            AND (fa.ambiente IS NULL OR fa.ambiente = $4)
          ORDER BY fa.tipo_dte, fa.folio, (fa.ambiente IS NULL), fa.dia
       ) anulados
       ORDER BY dia, "tipoDte", folio`,
      [tenantId, desdeDia, hastaDia, this.ambiente.actual().nombre],
    );
  }

  /** El nombre del negocio y, si se mira un local, el del local: van en el título de cada hoja. */
  async nombres(): Promise<{ negocio: string; local: string | null }> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const negocios: Array<{ nombre: string }> = await this.dataSource.query(`SELECT nombre FROM tenancy_tenants WHERE id = $1`, [tenantId]);
    const sucursales: Array<{ nombre: string }> =
      local !== null ? await this.dataSource.query(`SELECT nombre FROM tenancy_sucursales WHERE id = $1 AND tenant_id = $2`, [local, tenantId]) : [];
    const [negocio] = negocios;
    const [sucursal] = sucursales;
    return { negocio: negocio?.nombre ?? 'Tu negocio', local: sucursal?.nombre ?? null };
  }
}
