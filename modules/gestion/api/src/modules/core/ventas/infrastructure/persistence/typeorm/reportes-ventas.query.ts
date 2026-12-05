import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { diaDelNegocioSql } from '@shared/infrastructure/persistence/sql/dia-del-negocio.sql';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  brutoDeLinea,
  COLUMNAS_DE_LINEA,
  devueltoDeLaVenta,
  TOTAL_DEL_DOCUMENTO,
} from '@shared/infrastructure/persistence/sql/totales-de-linea.sql';

export interface TotalesDelPeriodo {
  documentos: number;
  neto: number;
  iva: number;
  total: number;
  /** Plata devuelta con notas de crédito en el mismo período. */
  devuelto: number;
  /** El IVA de esas notas: el IVA del período es `iva - ivaDevuelto` (28-11-2026). */
  ivaDevuelto: number;
  /**
   * LA GARANTÍA DE LOS CASCOS (#30 de la lista del 29-11): lo que se cobró por
   * "Envase en garantía" en el período. Está DENTRO de `total`: es plata del
   * cliente que se le devuelve cuando trae el envase, no una venta, y la
   * pantalla la saca de "Vendido" para mostrarla en su línea.
   */
  garantiaEnvases: number;
  /** La garantía devuelta con notas de crédito del período. Está dentro de `devuelto`. */
  garantiaDevuelta: number;
}

export interface VentasPorDia {
  dia: string;
  total: number;
  documentos: number;
}

export interface VentasPorLocal {
  sucursalId: string;
  nombre: string;
  total: number;
  documentos: number;
}

export interface RotacionPorMarca {
  marca: string;
  /** Cuántas unidades de esa marca se vendieron en el período. */
  unidadesVendidas: number;
  /** Cuánta plata dejó, al precio de venta. */
  vendido: number;
  /** Cuántas unidades hay hoy en góndola. */
  unidadesEnGondola: number;
  /** Cuánta plata está parada ahí, al costo. */
  plataParada: number;
  /** Días desde la última venta. `null` = no se vendió nada en el período. */
  diasSinVender: number | null;
}

export interface VentasPorProducto {
  productoId: string | null;
  descripcion: string;
  cantidad: number;
  /** Lo que se vendió, en pesos brutos. */
  vendido: number;
  /** Lo que costó comprarlo, o `null` si el producto no tiene costo cargado. */
  costo: number | null;
}

/**
 * El bruto, el neto y el IVA de cada línea salen de
 * `@shared/infrastructure/persistence/sql/totales-de-linea.sql`: es la MISMA
 * cuenta del dominio (`TotalesComprobante`) que usan el libro de ventas y el
 * arqueo de caja. `comprobantes_venta` no guarda totales —se derivan de las
 * líneas—, así que la cuenta hay que rehacerla en SQL; escribirla una vez es lo
 * que evita que Reportes y Caja digan cifras distintas por la misma venta en
 * cuanto aparezca una balanza, un descuento o una línea en modo neto.
 *
 * Los cortes que respetan el documento (el período, el día, el local) suman por
 * documento, porque el IVA de las líneas netas el dominio lo calcula ahí. Los
 * que no lo respetan (producto, marca) usan `brutoDeLinea`, que prorratea ese
 * IVA por línea; está explicado en el fragmento.
 */

/**
 * Los números que el dueño mira para decidir.
 *
 * Es una consulta de LECTURA y de infraestructura: no rehidrata agregados,
 * agrupa filas. Va acá y no en el front —que es como lo hace el Resumen— porque
 * un reporte de un mes son cientos de ventas con sus líneas: traerlas todas al
 * navegador para sumarlas es lento y además obligaría a paginar a mano.
 *
 * TODAS las consultas respetan el local activo por la misma regla del resto del
 * sistema: parado en un local se ven SUS números, en el consolidado los del
 * negocio entero. La única que ignora el filtro es `porLocal`, y a propósito:
 * su pregunta ES la comparación entre locales.
 *
 * Las ANULADAS quedan fuera de todo: una venta anulada no es plata que entró.
 * Las devoluciones, en `totales`, se informan aparte (con su IVA) en vez de
 * restarse: el dueño quiere ver cuánto vendió y cuánto le devolvieron, y la
 * pantalla hace la resta. En los cortes (el día, el local, lo más vendido) se
 * restan de cada venta desde el 28-11-2026, como en el Resumen y Mis ventas:
 * decían $40.909 donde el Resumen decía $37.229 por el mismo día.
 *
 * Cuenta las EMITIDAS y las CONGELADAS. Congelada es la boleta que el SII ya
 * aceptó: contaba solo 'emitida', así que cada boleta desaparecía del reporte
 * apenas el SII la aceptaba, y el negocio que emite de verdad veía $0.
 */
/**
 * CUÁNTOS PRODUCTOS MUESTRA "LO QUE MÁS SE VENDIÓ" en pantalla.
 *
 * Veinte es una tabla que se lee de un vistazo en el celular y responde la
 * pregunta de siempre ("¿qué es lo que más sale?"). El corte no es el problema:
 * el problema era que no se decía. Por eso al lado va `cuantosProductos()`, y el
 * archivo que se baja no lleva tope ninguno.
 */
export const PRODUCTOS_EN_PANTALLA = 20;

/**
 * Las líneas vendidas con su producto de catálogo, si lo tienen, y las
 * devueltas de esas mismas ventas con nota de crédito emitida, con `signo` -1
 * (28-11-2026): "Lo más vendido" contaba lo devuelto, y el arroz devuelto entero
 * seguía figurando vendido y con margen.
 */
const DESDE_LAS_LINEAS_VENDIDAS = `FROM comprobantes_venta c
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
         LEFT JOIN catalogo_productos p ON p.id = l.producto_id`;

/**
 * Las líneas LIBRES (sin producto de catálogo) se agrupan por su descripción, no
 * todas juntas: si no, quedaban en una sola fila que tomaba el nombre de
 * cualquiera de ellas y parecía un producto duplicado del catálogo.
 */
const AGRUPADO_POR_PRODUCTO = `GROUP BY l.producto_id,
                 CASE WHEN l.producto_id IS NULL THEN l.descripcion ELSE NULL END
        HAVING sum(l.signo * l.cantidad) <> 0`;

@Injectable()
export class ReportesVentasQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async totales(desde: Date, hasta: Date): Promise<TotalesDelPeriodo> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    const filtroLocal = local !== null ? 'AND c.sucursal_id = $4' : '';

    const [vendido] = await this.dataSource.query(
      `WITH lineas AS (
         SELECT l.documento_id, ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3 ${filtroLocal}
       ),
       por_documento AS (
         SELECT ${TOTAL_DEL_DOCUMENTO} AS total
           FROM lineas
          GROUP BY documento_id
       )
       SELECT
         (SELECT count(*)::int
            FROM comprobantes_venta c
           WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
             AND c.fecha >= $2 AND c.fecha <= $3 ${filtroLocal}) AS documentos,
         COALESCE((SELECT sum(neto_de_linea) FROM lineas), 0)::int AS neto,
         COALESCE((SELECT sum(total) FROM por_documento), 0)::int AS bruto`,
      params,
    );

    // La devolución cuenta en el local donde se hizo. Ya no hay notas sin
    // local (la migración `1785800000000` las rellenó y dejó la columna
    // obligatoria): antes las que quedaban sin local se sumaban en TODOS los
    // locales, y la suma de los locales daba más que el negocio entero.
    const filtroLocalNc = local !== null ? 'AND n.sucursal_id = $4' : '';
    const [devoluciones]: Array<{ devuelto: number; neto: number }> = await this.dataSource.query(
      `WITH lineas AS (
         SELECT l.documento_id, ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN notas_credito n
             ON n.id = l.documento_id AND l.documento_tipo = 'nota_credito'
          WHERE n.tenant_id = $1
            -- Solo lo que salió de verdad: un borrador que no se pudo emitir (sin
            -- folios, sin respuesta del SII) no le devolvió plata a nadie, y
            -- contarlo mostraba "Devuelto $2.200" por una devolución que no pasó.
            AND n.estado IN ('emitida', 'congelada')
            AND n.fecha >= $2 AND n.fecha <= $3 ${filtroLocalNc}
       ),
       por_documento AS (
         SELECT ${TOTAL_DEL_DOCUMENTO} AS total
           FROM lineas
          GROUP BY documento_id
       )
       SELECT COALESCE((SELECT sum(total) FROM por_documento), 0)::int AS devuelto,
              COALESCE((SELECT sum(neto_de_linea) FROM lineas), 0)::int AS neto`,
      params,
    );

    // La garantía del casco, aparte (#30): ya va dentro del total y de lo
    // devuelto; se informa para que la pantalla la saque de lo vendido.
    const [garantia]: Array<{ cobrada: number; devuelta: number }> = await this.dataSource.query(
      `SELECT
         COALESCE((SELECT sum(${brutoDeLinea('l')})
                     FROM lineas_venta l
                     JOIN comprobantes_venta c
                       ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
                    WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
                      AND c.fecha >= $2 AND c.fecha <= $3 ${filtroLocal}
                      AND l.garantia_envase), 0)::int AS cobrada,
         COALESCE((SELECT sum(${brutoDeLinea('l')})
                     FROM lineas_venta l
                     JOIN notas_credito n
                       ON n.id = l.documento_id AND l.documento_tipo = 'nota_credito'
                    WHERE n.tenant_id = $1 AND n.estado IN ('emitida', 'congelada')
                      AND n.fecha >= $2 AND n.fecha <= $3 ${filtroLocalNc}
                      AND l.garantia_envase), 0)::int AS devuelta`,
      params,
    );

    return {
      documentos: vendido.documentos,
      neto: vendido.neto,
      iva: vendido.bruto - vendido.neto,
      total: vendido.bruto,
      devuelto: devoluciones.devuelto,
      ivaDevuelto: devoluciones.devuelto - devoluciones.neto,
      garantiaEnvases: garantia.cobrada,
      garantiaDevuelta: garantia.devuelta,
    };
  }

  async porDia(desde: Date, hasta: Date): Promise<VentasPorDia[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      // El día se agrupa en la zona horaria de Chile: agrupar en UTC parte el
      // día a las 21:00 y las ventas de la tarde caen en el día siguiente. Y
      // con el corte del negocio (24-10-2026): con el día terminando a las
      // 05:00, lo vendido de madrugada es de ayer.
      `WITH lineas AS (
         SELECT c.id AS documento_id,
                ${diaDelNegocioSql('c.fecha', '$1')} AS dia,
                ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3
            ${local !== null ? 'AND c.sucursal_id = $4' : ''}
       ),
       por_documento AS (
         SELECT dia, ${TOTAL_DEL_DOCUMENTO} - ${devueltoDeLaVenta('lineas.documento_id')} AS total
           FROM lineas
          GROUP BY documento_id, dia
       )
       SELECT dia,
              COALESCE(sum(total), 0)::int AS total,
              count(*)::int AS documentos
         FROM por_documento
        GROUP BY dia
        ORDER BY dia`,
      params,
    );
  }

  /**
   * Cuánto vendió cada local. NO filtra por el local activo a propósito: la
   * pregunta de este reporte es justamente la comparación. Los locales sin
   * ventas aparecen en cero (LEFT JOIN), porque "no vendió nada" también es una
   * respuesta.
   */
  async porLocal(desde: Date, hasta: Date): Promise<VentasPorLocal[]> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id AS documento_id, c.sucursal_id, ${COLUMNAS_DE_LINEA('l')}
           FROM comprobantes_venta c
           JOIN lineas_venta l
             ON l.documento_id = c.id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3
       ),
       por_documento AS (
         SELECT documento_id, sucursal_id, ${TOTAL_DEL_DOCUMENTO} - ${devueltoDeLaVenta('lineas.documento_id')} AS total
           FROM lineas
          GROUP BY documento_id, sucursal_id
       )
       SELECT s.id AS "sucursalId",
              s.nombre,
              COALESCE(sum(d.total), 0)::int AS total,
              count(d.documento_id)::int AS documentos
         FROM tenancy_sucursales s
         LEFT JOIN por_documento d ON d.sucursal_id = s.id
        WHERE s.tenant_id = $1
        GROUP BY s.id, s.nombre, s.es_casa_matriz
        ORDER BY s.es_casa_matriz DESC, s.nombre`,
      [tenantId, desde, hasta],
    );
  }

  /**
   * Qué se vendió, y cuánto costó comprarlo.
   *
   * EL COSTO SALE DE LA LÍNEA, CONGELADO EL DÍA DE LA VENTA. Antes salía del
   * catálogo, o sea el costo que el producto tiene el día que se MIRA el
   * reporte: una venta de marzo se medía contra un costo de agosto, y si el
   * proveedor había subido en el medio, marzo aparecía perdiendo plata que en
   * marzo se ganó.
   *
   * EL COALESCE NO ES POR LAS DUDAS: las líneas vendidas antes de que la
   * columna existiera tienen `costo_unitario` en NULL, y sin el respaldo todos
   * los meses anteriores se apagarían de golpe y la pantalla los pintaría "sin
   * costo". Para esas, el costo actual sigue siendo la mejor aproximación que
   * hay, que es exactamente lo que este reporte hacía hasta ahora. A medida que
   * pasen los meses el respaldo se usa cada vez menos, solo.
   */
  async porProducto(desde: Date, hasta: Date, limite: number | null = PRODUCTOS_EN_PANTALLA): Promise<VentasPorProducto[]> {
    const { params, donde } = this.recorteDelPeriodo(desde, hasta);
    // `limite` va último para no correr la numeración del filtro por local.
    const tope = limite === null ? '' : `LIMIT $${params.push(limite)}`;
    return this.dataSource.query(
      `SELECT l.producto_id AS "productoId",
              min(l.descripcion) AS descripcion,
              sum(l.signo * l.cantidad)::float AS cantidad,
              sum(l.signo * ${brutoDeLinea('l')})::int AS vendido,
              CASE WHEN bool_and(COALESCE(l.costo_unitario, p.costo) IS NULL) THEN NULL
                   ELSE sum(l.signo * COALESCE(l.costo_unitario, p.costo, 0) * l.cantidad)::int END AS costo
         ${DESDE_LAS_LINEAS_VENDIDAS}
        WHERE ${donde}
        ${AGRUPADO_POR_PRODUCTO}
        ORDER BY vendido DESC
        ${tope}`,
      params,
    );
  }

  /**
   * CUÁNTOS PRODUCTOS DISTINTOS SE VENDIERON en el período.
   *
   * Existe para poder decirlo: la pantalla muestra los primeros
   * `PRODUCTOS_EN_PANTALLA` y hasta ahora cortaba ahí sin avisar, así que el
   * almacén que vende 300 cosas veía 20 y se quedaba con que esas eran todas.
   * Cuenta exactamente las filas que devolvería `porProducto()` sin tope, con
   * el mismo WHERE y el mismo GROUP BY: si no fueran la misma pregunta, el
   * "de 312" de la pantalla no tendría nada que ver con la tabla de al lado.
   */
  async cuantosProductos(desde: Date, hasta: Date): Promise<number> {
    const { params, donde } = this.recorteDelPeriodo(desde, hasta);
    const [fila] = (await this.dataSource.query(
      `SELECT count(*)::int AS cuantos
         FROM (
           SELECT 1
             ${DESDE_LAS_LINEAS_VENDIDAS}
            WHERE ${donde}
            ${AGRUPADO_POR_PRODUCTO}
         ) t`,
      params,
    )) as Array<{ cuantos: number }>;
    return Number(fila?.cuantos ?? 0);
  }

  /**
   * El WHERE que comparten las dos consultas de producto, con sus parámetros
   * en el mismo orden. Se arma una sola vez para que la lista y el conteo no
   * puedan mirar períodos distintos.
   */
  private recorteDelPeriodo(desde: Date, hasta: Date): { params: unknown[]; donde: string } {
    const params: unknown[] = [TenantContext.currentTenantId(), desde, hasta];
    const local = SucursalContext.filtro();
    const porLocal = local !== null ? ` AND c.sucursal_id = $${params.push(local)}` : '';
    return {
      params,
      donde: `c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
          AND c.fecha >= $2 AND c.fecha <= $3${porLocal}`,
    };
  }

  /**
   * CUÁL MARCA SE MUEVE Y CUÁL ESTÁ PARADA.
   *
   * La botillería vive de tener las veinte marcas, y el aviso de stock mínimo
   * no le sirve para eso: avisa cuando ya NO queda. Lo que hace falta es lo
   * contrario, ver la marca que lleva un mes ocupando góndola y plata sin
   * venderse, porque esa es la que hay que rematar o dejar de pedir.
   *
   * Sale de las dos mitades: lo VENDIDO en el período y lo que hay PARADO hoy,
   * al costo. Los productos sin marca cargada quedan fuera: mostrarlos todos
   * juntos como "sin marca" sería la fila más grande de la tabla y no diría
   * nada.
   */
  async porMarca(desde: Date, hasta: Date): Promise<RotacionPorMarca[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);

    return this.dataSource.query(
      `WITH vendido AS (
         SELECT p.marca,
                sum(l.cantidad)::float AS unidades,
                sum(${brutoDeLinea('l')})::int AS plata,
                max(c.fecha) AS ultima
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
           JOIN catalogo_productos p ON p.id = l.producto_id
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3
            AND p.marca IS NOT NULL AND p.marca <> ''
            ${local !== null ? 'AND c.sucursal_id = $4' : ''}
          GROUP BY p.marca
       ),
       parado AS (
         SELECT p.marca,
                sum(s.saldo_actual)::float AS unidades,
                sum(COALESCE(p.costo, 0) * s.saldo_actual)::int AS plata
           FROM inventario_stocks s
           JOIN catalogo_productos p ON p.id = s.producto_id
          WHERE s.tenant_id = $1
            AND p.marca IS NOT NULL AND p.marca <> ''
            AND s.saldo_actual > 0
            ${local !== null ? 'AND s.sucursal_id = $4' : ''}
          GROUP BY p.marca
       )
       SELECT COALESCE(v.marca, e.marca) AS marca,
              COALESCE(v.unidades, 0)::float AS "unidadesVendidas",
              COALESCE(v.plata, 0)::int AS vendido,
              COALESCE(e.unidades, 0)::float AS "unidadesEnGondola",
              COALESCE(e.plata, 0)::int AS "plataParada",
              -- Días desde la última venta. \`null\` = no se vendió NADA de esa
              -- marca en el período, que es justo la señal que se busca.
              CASE WHEN v.ultima IS NULL THEN NULL
                   ELSE (CURRENT_DATE - v.ultima::date)::int END AS "diasSinVender"
         FROM vendido v
         FULL OUTER JOIN parado e ON e.marca = v.marca
        ORDER BY vendido DESC, "plataParada" DESC`,
      params,
    );
  }
}
