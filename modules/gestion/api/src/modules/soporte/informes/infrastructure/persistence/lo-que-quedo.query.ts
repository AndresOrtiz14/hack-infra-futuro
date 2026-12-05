import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { netoDeLinea } from '@shared/infrastructure/persistence/sql/totales-de-linea.sql';
import { PartesDelPeriodo } from '../../application/lo-que-quedo';

/**
 * LO QUE FALTÓ AL CONTAR EL STOCK (28-11-2026). El robo hormiga y lo que se
 * rompió sin anotarlo aparecen recién al contar, y "Lo que quedó" los ignoraba:
 * en la prueba del 28-11 el conteo encontró $2.197 de faltantes y el informe
 * decía que te quedaba eso de más.
 *
 * Cuentan las correcciones que hizo una persona: la toma de inventario
 * (`conteo`) y el "Recontar" de Stock (`ajuste_manual` con la clave de la
 * pantalla, `ajuste-manual:`). El cierre de una ficha que pasó a receta también
 * es `ajuste_manual`, pero sin clave, y no es una pérdida: queda fuera.
 *
 * El ajuste guarda la diferencia SIN signo; su sentido sale del saldo del
 * movimiento anterior del mismo producto en el mismo local, igual que en
 * `conteo-de-inventario.ts`. Uno sin nada antes no se puede leer y no cuenta.
 *
 * Se suma por producto y local en el período, y solo cuenta si faltó: un
 * conteo equivocado que se corrigió al rato (contaste 0 cervezas, recontaste
 * 48) se anula solo, y lo que sobra no se cuenta como ganancia, porque casi
 * siempre es mercadería que entró sin anotarse.
 */
const LO_QUE_FALTO_AL_CONTAR = (filtroLocal: string): string => `
  WITH correcciones AS (
    SELECT m.producto_id, m.sucursal_id, m.cantidad_resultante - antes.cantidad_resultante AS diferencia
      FROM inventario_movimientos m
      JOIN LATERAL (
        SELECT a.cantidad_resultante
          FROM inventario_movimientos a
         WHERE a.tenant_id = m.tenant_id AND a.producto_id = m.producto_id AND a.sucursal_id = m.sucursal_id
           AND a.fecha < m.fecha
         ORDER BY a.fecha DESC
         LIMIT 1
      ) antes ON true
     WHERE m.tenant_id = $1 AND m.tipo = 'ajuste'
       AND (m.motivo = 'conteo' OR (m.motivo = 'ajuste_manual' AND m.referencia_id LIKE 'ajuste-manual:%'))
       AND m.fecha >= $2 AND m.fecha <= $3 ${filtroLocal}
  ),
  por_producto AS (
    SELECT producto_id, sum(diferencia) AS neto FROM correcciones GROUP BY producto_id, sucursal_id
  )
  SELECT COALESCE(sum(round(-x.neto * p.costo)) FILTER (WHERE x.neto < 0 AND p.costo IS NOT NULL), 0)::int AS falto
    FROM por_producto x
    LEFT JOIN catalogo_productos p ON p.id = x.producto_id`;

/** Un gasto del período, para la hoja del Excel. */
export interface GastoDelPeriodo {
  /** 'AAAA-MM-DD'. */
  dia: string;
  categoria: string;
  descripcion: string;
  /** El nombre del local, o `null` si es General del negocio. */
  local: string | null;
  monto: number;
  /** El IVA de la factura del gasto, o `null` si no trae factura (24-10-2026). */
  ivaFactura: number | null;
  /** Lo que resta en "Lo que quedó": el neto si trae factura, el monto entero si no, y cero si es mercadería. */
  seResta: number;
}

/**
 * LO QUE RESTA UN GASTO (24-10-2026): sin IVA si trae factura, porque ese IVA
 * se recupera como crédito fiscal (las ventas también se cuentan sin IVA). Sin
 * factura, entero, como todos los gastos de antes.
 */
const LO_QUE_RESTA = `(monto_total - COALESCE(iva_factura, 0))`;

/**
 * LA MERCADERÍA ANOTADA EN GASTOS NO SE RESTA DOS VECES (28-11-2026). "Lo que
 * quedó" ya resta lo que costó lo vendido; si además resta lo que se pagó por
 * esa mercadería en Gastos (la categoría "Mercadería" con la que nace cada
 * negocio), el pan del mes se resta dos veces y el dueño cree que pierde. Se
 * reconoce por el nombre de la categoría: empieza con "mercader", con o sin
 * tilde y en mayúscula o minúscula. Un flete ("Transporte de mercadería") no
 * calza y se sigue restando, porque ese sí es un gasto.
 */
const esMercaderia = (gasto: string): string => `EXISTS (
  SELECT 1 FROM compras_categorias_gasto cm
   WHERE cm.id = ${gasto}.categoria_id AND cm.tenant_id = ${gasto}.tenant_id
     AND lower(translate(trim(cm.nombre), 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou')) LIKE 'mercader%'
)`;
const ES_MERCADERIA = esMercaderia('compras_gastos');

/**
 * LAS PARTES DE "LO QUE QUEDÓ" (19-10-2026), en tres consultas de lectura.
 *
 * - Lo vendido: el neto de las líneas de las ventas vigentes (emitidas y
 *   congeladas, igual que Reportes), con la cuenta de `totales-de-linea.sql`.
 * - Sin la garantía del casco (28-11-2026): la línea "Envase en garantía" es
 *   plata del cliente que se le devuelve cuando trae el envase, no una venta
 *   (por eso va sin IVA). Contarla inflaba lo vendido y, como no tiene
 *   producto ni costo, encima avisaba "1 producto vendido no tiene costo".
 * - El costo: el de la línea, congelado el día de la venta, y si no lo tiene,
 *   el del catálogo (el mismo respaldo de "Lo más vendido" en Reportes).
 * - Lo devuelto: las notas de crédito emitidas del período sobre ventas que
 *   siguen vigentes (una venta anulada ya no cuenta, y restar también su nota
 *   la contaría dos veces). Lo que vuelve con costo devuelve su costo: la
 *   mercadería volvió al estante.
 * - Lo que se perdió (28-11-2026), valorizado al costo del catálogo como en
 *   "Lo que se perdió" de Reportes: la merma anotada, y lo que faltó al contar
 *   el stock (ver `LO_QUE_FALTO_AL_CONTAR`).
 * - La comisión de las recargas y pagos de cuentas vigentes del período: es
 *   lo único de esa plata que es del negocio (28-11-2026).
 * - Los gastos registrados del período (su fecha es un día, sin hora), sin el
 *   IVA de su factura los que la traen (24-10-2026), y sin la mercadería, que
 *   se dice aparte (28-11-2026, ver `esMercaderia`). Parado
 *   en un local se restan los suyos y los generales del negocio se dicen
 *   aparte, igual que el Resumen; mirando todos, se restan todos.
 *
 * Respeta el local activo como el resto de los informes.
 */
@Injectable()
export class LoQueQuedoQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async partes(desde: Date, hasta: Date, desdeDia: string, hastaDia: string): Promise<PartesDelPeriodo> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    const filtroVenta = local !== null ? 'AND c.sucursal_id = $4' : '';
    const filtroNota = local !== null ? 'AND n.sucursal_id = $4' : '';

    const [vendido]: Array<{ neto: number; costo: number; sin_costo: number; vendido_sin_costo: number }> =
      await this.dataSource.query(
        `WITH lineas AS (
           SELECT COALESCE(l.producto_id::text, 'libre:' || l.descripcion) AS producto,
                  l.cantidad,
                  COALESCE(l.costo_unitario, p.costo) AS costo_unitario,
                  ${netoDeLinea('l')} AS neto
             FROM lineas_venta l
             JOIN comprobantes_venta c ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
             LEFT JOIN catalogo_productos p ON p.id = l.producto_id
            WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
              AND c.fecha >= $2 AND c.fecha <= $3 ${filtroVenta}
              AND NOT l.garantia_envase
         )
         SELECT COALESCE(sum(neto), 0)::int AS neto,
                COALESCE(round(sum(costo_unitario * cantidad) FILTER (WHERE costo_unitario IS NOT NULL)), 0)::int AS costo,
                count(DISTINCT producto) FILTER (WHERE costo_unitario IS NULL)::int AS sin_costo,
                COALESCE(sum(neto) FILTER (WHERE costo_unitario IS NULL), 0)::int AS vendido_sin_costo
           FROM lineas`,
        params,
      );

    const [devuelto]: Array<{ neto: number; costo: number }> = await this.dataSource.query(
      `WITH lineas AS (
         SELECT l.cantidad, COALESCE(l.costo_unitario, p.costo) AS costo_unitario, ${netoDeLinea('l')} AS neto
           FROM lineas_venta l
           JOIN notas_credito n ON n.id = l.documento_id AND l.documento_tipo = 'nota_credito'
           JOIN comprobantes_venta c ON c.id = n.comprobante_id AND c.estado IN ('emitida', 'congelada')
           LEFT JOIN catalogo_productos p ON p.id = l.producto_id
          WHERE n.tenant_id = $1 AND n.estado IN ('emitida', 'congelada')
            AND n.fecha >= $2 AND n.fecha <= $3 ${filtroNota}
            AND NOT l.garantia_envase
       )
       SELECT COALESCE(sum(neto), 0)::int AS neto,
              COALESCE(round(sum(costo_unitario * cantidad) FILTER (WHERE costo_unitario IS NOT NULL)), 0)::int AS costo
         FROM lineas`,
      params,
    );

    // La merma, por producto como "Lo que se perdió" (`merma.query.ts`), así
    // los dos números coinciden al peso.
    const filtroMovimiento = local !== null ? 'AND m.sucursal_id = $4' : '';
    const [merma]: Array<{ costo: number }> = await this.dataSource.query(
      `SELECT COALESCE(sum(costo), 0)::int AS costo
         FROM (SELECT abs(sum(m.cantidad) * p.costo)::int AS costo
                 FROM inventario_movimientos m
                 JOIN catalogo_productos p ON p.id = m.producto_id
                WHERE m.tenant_id = $1 AND m.motivo = 'merma' AND p.costo IS NOT NULL
                  AND m.fecha >= $2 AND m.fecha <= $3 ${filtroMovimiento}
                GROUP BY m.producto_id, p.costo) t`,
      params,
    );
    const [falto]: Array<{ falto: number }> = await this.dataSource.query(LO_QUE_FALTO_AL_CONTAR(filtroMovimiento), params);
    const [servicios]: Array<{ comision: number }> = await this.dataSource.query(
      `SELECT COALESCE(sum(comision), 0)::int AS comision
         FROM tesoreria_operaciones_servicio
        WHERE tenant_id = $1 AND anulada_en IS NULL AND fecha >= $2 AND fecha <= $3
          ${local !== null ? 'AND sucursal_id = $4' : ''}`,
      params,
    );

    const paramsGasto: unknown[] = [tenantId, desdeDia, hastaDia];
    if (local !== null) paramsGasto.push(local);
    const [gastos]: Array<{ propios: number; generales: number; mercaderia: number }> = await this.dataSource.query(
      local !== null
        ? `SELECT COALESCE(sum(${LO_QUE_RESTA}) FILTER (WHERE sucursal_id = $4 AND NOT ${ES_MERCADERIA}), 0)::int AS propios,
                  COALESCE(sum(${LO_QUE_RESTA}) FILTER (WHERE sucursal_id IS NULL AND NOT ${ES_MERCADERIA}), 0)::int AS generales,
                  COALESCE(sum(${LO_QUE_RESTA}) FILTER (WHERE sucursal_id = $4 AND ${ES_MERCADERIA}), 0)::int AS mercaderia
             FROM compras_gastos
            WHERE tenant_id = $1 AND estado = 'registrado' AND fecha >= $2::date AND fecha <= $3::date`
        : `SELECT COALESCE(sum(${LO_QUE_RESTA}) FILTER (WHERE NOT ${ES_MERCADERIA}), 0)::int AS propios, 0 AS generales,
                  COALESCE(sum(${LO_QUE_RESTA}) FILTER (WHERE ${ES_MERCADERIA}), 0)::int AS mercaderia
             FROM compras_gastos
            WHERE tenant_id = $1 AND estado = 'registrado' AND fecha >= $2::date AND fecha <= $3::date`,
      paramsGasto,
    );

    return {
      netoVendido: vendido.neto,
      netoDevuelto: devuelto.neto,
      costoVendido: vendido.costo,
      costoDevuelto: devuelto.costo,
      merma: merma.costo,
      faltoAlContar: falto.falto,
      comisionDeServicios: servicios.comision,
      productosSinCosto: vendido.sin_costo,
      vendidoSinCosto: vendido.vendido_sin_costo,
      gastos: gastos.propios,
      gastosGenerales: Number(gastos.generales),
      gastosDeMercaderia: gastos.mercaderia,
    };
  }

  /**
   * Los gastos registrados del período, uno por uno, para el Excel. Parado en
   * un local, los suyos y los generales del negocio (la hoja dice cuál es
   * cuál); mirando todos, todos.
   */
  async gastos(desdeDia: string, hastaDia: string): Promise<GastoDelPeriodo[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desdeDia, hastaDia];
    if (local !== null) params.push(local);
    const filas: Array<{
      dia: string;
      categoria: string | null;
      descripcion: string;
      local: string | null;
      monto: number;
      iva_factura: number | null;
      es_mercaderia: boolean;
    }> =
      await this.dataSource.query(
        `SELECT to_char(g.fecha, 'YYYY-MM-DD') AS dia, cg.nombre AS categoria, g.descripcion,
                s.nombre AS local, g.monto_total AS monto, g.iva_factura,
                ${esMercaderia('g')} AS es_mercaderia
           FROM compras_gastos g
           LEFT JOIN compras_categorias_gasto cg ON cg.id = g.categoria_id AND cg.tenant_id = g.tenant_id
           LEFT JOIN tenancy_sucursales s ON s.id = g.sucursal_id
          WHERE g.tenant_id = $1 AND g.estado = 'registrado' AND g.fecha >= $2::date AND g.fecha <= $3::date
            ${local !== null ? 'AND (g.sucursal_id = $4 OR g.sucursal_id IS NULL)' : ''}
          ORDER BY g.fecha, g.descripcion`,
        params,
      );
    return filas.map(({ iva_factura, es_mercaderia, ...f }) => {
      const iva = iva_factura == null ? null : Number(iva_factura);
      return {
        ...f,
        categoria: f.categoria ?? 'Sin categoría',
        monto: Number(f.monto),
        ivaFactura: iva,
        // La mercadería no se resta: ya se restó lo que costó lo vendido.
        seResta: es_mercaderia ? 0 : Number(f.monto) - (iva ?? 0),
      };
    });
  }
}
