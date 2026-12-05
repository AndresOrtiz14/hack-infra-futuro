import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

export interface FilaLibroCompras {
  fecha: string;
  numeroDocumento: string;
  rutProveedor: string | null;
  proveedor: string;
  neto: number;
  iva: number;
  /** Impuesto a las bebidas y otros que la factura cobra aparte del IVA. */
  otrosImpuestos: number;
  /**
   * El impuesto a las bebidas separado por código, con su tasa, que es como lo
   * pide el libro ("otros impuestos": código, tasa y monto). Vacío en las
   * facturas sin ILA y en las anteriores al 18-10-2026, que solo guardaban el
   * total en `otrosImpuestos`.
   */
  ilaPorCodigo: Array<{ codigo: string; tasa: number; monto: number }>;
  total: number;
  anulada: boolean;
  /**
   * 'factura', 'factura_exenta' o 'nota_credito'. La nota de crédito va con los
   * montos en NEGATIVO: le resta al neto, al IVA crédito y al total del mes,
   * que es como la suma el contador.
   */
  tipoDocumento: string;
}

/**
 * El libro de compras del período, factura por factura.
 *
 * La otra mitad de lo que el contador pide cada mes. Igual que el de ventas,
 * incluye las anuladas marcadas en vez de esconderlas.
 *
 * NO filtra por local: una factura de compra es una deuda del NEGOCIO, no de un
 * local, y el libro se declara por RUT. (La mercadería sí entra al stock de un
 * local; eso es otra cosa y vive en inventario.)
 *
 * SÍ filtra por tipo de documento: al registro de compras del SII solo entra lo
 * que da crédito fiscal, o sea la factura. La verdulería carga también lo que
 * compró en la feria con boleta o sin papel, y meterlo acá le inflaría el
 * crédito fiscal con IVA que no puede probar. Esa compra existe igual y cuenta
 * para el costo y el margen; lo único que no hace es entrar al libro.
 */
@Injectable()
export class LibroComprasQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async filas(desde: Date, hasta: Date): Promise<FilaLibroCompras[]> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.query(
      // `compras_facturas.tenant_id` es uuid (a diferencia de ventas, que es
      // varchar): el cast explícito evita el "operator does not exist".
      `SELECT to_char(f.fecha, 'YYYY-MM-DD') AS fecha,
              f.numero_documento AS "numeroDocumento",
              p.rut AS "rutProveedor",
              coalesce(p.nombre, '') AS proveedor,
              f.neto * s.signo AS neto,
              f.iva * s.signo AS iva,
              f.otros_impuestos * s.signo AS "otrosImpuestos",
              CASE WHEN s.signo = 1 THEN coalesce(f.ila_por_codigo, '[]'::jsonb)
                   ELSE coalesce((SELECT jsonb_agg(jsonb_set(i, '{monto}', to_jsonb(-(i->>'monto')::numeric)))
                                    FROM jsonb_array_elements(f.ila_por_codigo) i), '[]'::jsonb)
              END AS "ilaPorCodigo",
              f.total * s.signo AS total,
              (f.estado = 'anulada') AS anulada,
              coalesce(f.tipo_documento, 'factura') AS "tipoDocumento"
         FROM compras_facturas f
         -- El proveedor, SOLO si es de este negocio (revisión del 28-11-2026,
         -- #64): sin el filtro, una compra que apuntara a un proveedor ajeno le
         -- mostraba al contador el nombre y el RUT de otro negocio. LEFT y no
         -- JOIN: la compra sigue en el libro, porque su IVA crédito es de acá.
         LEFT JOIN compras_proveedores p ON p.id = f.proveedor_id AND p.tenant_id = f.tenant_id
         CROSS JOIN LATERAL (SELECT CASE WHEN f.tipo_documento = 'nota_credito' THEN -1 ELSE 1 END AS signo) s
        WHERE f.tenant_id = $1::uuid
          AND coalesce(f.tipo_documento, 'factura') IN ('factura', 'factura_exenta', 'nota_credito')
          -- fecha es un día sin hora y desde/hasta son instantes: el
          -- primero y el último del mes en Chile. Se pasan a día chileno antes
          -- de comparar. Sin eso, Postgres cortaba el instante a día tal como
          -- lo escribía el driver, que en producción es UTC: el último
          -- instante del 30-11 llegaba como el 1-12 y las compras de ese día
          -- entraban al libro de noviembre. hasta es inclusivo.
          AND f.fecha >= ($2::timestamptz AT TIME ZONE 'America/Santiago')::date
          AND f.fecha <= ($3::timestamptz AT TIME ZONE 'America/Santiago')::date
        ORDER BY f.fecha, f.numero_documento`,
      [tenantId, desde, hasta],
    );
  }
}
