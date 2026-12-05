import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { FiltroComprobantes, normalizarFiltro } from '../../../domain/repositories/filtro-comprobantes';
import { condicionDeBusqueda, condicionDeMedioPago, condicionDeVendedor, textoDeBusqueda } from './busqueda-de-ventas';

export interface ResumenDeVentas {
  /** Cuántos documentos VENDIDOS hay con ese filtro, sin paginar. */
  cantidad: number;
  /** Lo que esos documentos dejaron, ya descontadas las notas de crédito. */
  monto: number;
  /**
   * El texto del buscador que se aplicó, o `null` si no se buscó nada.
   *
   * SE DEVUELVE PARA QUE LA PANTALLA SEPA SI LE ENTENDIERON. Un servidor
   * anterior a esto ignora el parámetro en silencio (el ValidationPipe
   * descarta lo que no está en el DTO) y contestaría los números del período
   * entero mientras la tabla muestra tres boletas: el número grande diría
   * $324.251 arriba de una búsqueda de $6.000. Con este campo, el front que no
   * lo ve sabe que el resumen no entendió la búsqueda, vuelve a sumar lo que
   * tiene cargado y lo dice, en vez de mostrar una cifra ajena como si fuera la
   * de la búsqueda.
   */
  busca: string | null;
  /** El medio de pago que se aplicó, por la misma razón que `busca`. Solo si vino. */
  medioPago?: string;
  /** La persona que se aplicó, por la misma razón que `busca`. Solo si vino. */
  vendedorId?: string;
}

/**
 * Los estados en los que la venta existe tributariamente y suma a "Vendido".
 * Mismo criterio que `reportes-ventas.query.ts`, `dashboard-avanzado.query.ts`
 * y el `esVentaVigente()` del front: `congelada` es el estado al que pasa la
 * venta cuando el SII ACEPTA su DTE, o sea que es MÁS definitiva que `emitida`.
 */
const ESTADOS_VIGENTES = ['emitida', 'congelada'];

/**
 * `Math.round(a × b)` tal como lo hace el dominio, y no el `round()` de
 * `numeric`.
 *
 * `Money.multiplicarPor()` es `Math.round(pesos * factor)`: multiplica dos
 * doubles IEEE y redondea. El `round()` de Postgres trabaja sobre `numeric`,
 * que es decimal exacto, así que en el mostrador los dos no siempre dan lo
 * mismo: tomate a $1.290 el kilo, 0,35 kg. En decimal exacto eso es $451,50 y
 * `numeric` redondea a $452; en double el producto es 451,49999999999994 y el
 * dominio redondea a $451. La fila de la tabla dice $451 y el resumen decía
 * $452.
 *
 * Con el mismo double y la misma multiplicación, `floor(x + 0,5)` reproduce el
 * `Math.round` de V8 peso a peso. El `::bigint` de vuelta importa: sin él, la
 * suma del documento quedaría en `double precision` y el `round()` del IVA
 * pasaría a ser el de punto flotante, cuyo desempate es dependiente de la
 * plataforma (el de `numeric` es siempre "medio para arriba", igual que
 * `Math.round`).
 */
function comoRedondeaElDominio(precio: string, cantidad: string): string {
  return `floor((${precio}::double precision * ${cantidad}::double precision) + 0.5)::bigint`;
}

/**
 * LAS DOS CIFRAS DE "MIS VENTAS" PARA EL FILTRO COMPLETO, no para la página.
 *
 * `GET /ventas` devuelve una página, así que el que suma en pantalla suma lo
 * que alcanzó a cargar: con el filtro Mes, don Claudio veía 100 documentos y
 * $294.601 cuando eran 109 y $324.251. Esta consulta responde la misma
 * pregunta sobre TODAS las filas del filtro y devuelve dos números, sin traer
 * una sola venta.
 *
 * QUÉ PREGUNTA RESPONDE: exactamente la de la pantalla, que NO es "cuánto suma
 * la tabla". Arriba de Mis ventas dice "Vendido", y eso son los documentos
 * VIGENTES (emitida y congelada) menos lo que se devolvió con notas de crédito.
 * Un borrador todavía no le vendió nada a nadie, una anulada dejó de existir, y
 * una boleta devuelta entera no dejó un peso. Por eso:
 *
 *  - Si el filtro no nombra estados, cuentan solo los vigentes. Quien quiera
 *    otros los pide (`?estado=borrador`) y se le contestan esos, el mismo
 *    filtro que aplicaría `GET /ventas`.
 *  - A cada documento se le resta lo acreditado con notas de crédito EMITIDAS o
 *    CONGELADAS, con el mismo criterio y la misma cuenta que
 *    `AcreditadoPorVentaQuery`, que es la que le pone `acreditado` a cada fila
 *    del listado. Así los dos números se explican con la misma aritmética: el
 *    resumen es la suma de los "total menos acreditado" de la tabla.
 *
 * QUÉ CUENTA COMO TOTAL: el TOTAL del documento (neto gravado + exento + IVA),
 * el mismo `totales.total` que el listado trae en cada fila. Se recalcula desde
 * las líneas porque `comprobantes_venta` no guarda totales (RN-05, los totales
 * SIEMPRE se derivan de los ítems), igual que hace `reportes-ventas.query.ts`.
 *
 * (Los reportes del dueño son otra pregunta todavía: ahí las devoluciones se
 * muestran aparte en vez de restarse del total vendido.)
 *
 * El local sale del `SucursalContext`, igual que en el listado: parado en un
 * local se resume ESE local, en el consolidado el negocio entero.
 */
/** El total de cada documento del filtro, con la misma cuenta que el resumen sin medio. */
function totalesPorDocumento(donde: string): string {
  return `SELECT d.documento_id AS id, (d.bruto + d.exento + d.gravado + round(d.gravado * 0.19)) AS total
            FROM (
              SELECT l.documento_id,
                COALESCE(sum(CASE WHEN l.precio_unitario_bruto IS NOT NULL
                                  THEN ${comoRedondeaElDominio('l.precio_unitario_bruto', 'l.cantidad')} - COALESCE(l.descuento, 0)
                                  ELSE 0 END), 0) AS bruto,
                COALESCE(sum(CASE WHEN l.precio_unitario_bruto IS NULL AND l.tasa_iva = '0'
                                  THEN ${comoRedondeaElDominio('l.precio_unitario', 'l.cantidad')}
                                  ELSE 0 END), 0) AS exento,
                COALESCE(sum(CASE WHEN l.precio_unitario_bruto IS NULL AND l.tasa_iva <> '0'
                                  THEN ${comoRedondeaElDominio('l.precio_unitario', 'l.cantidad')}
                                  ELSE 0 END), 0) AS gravado
                FROM lineas_venta l
                JOIN comprobantes_venta c
                  ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
               WHERE ${donde}
               GROUP BY l.documento_id
            ) d`;
}

/**
 * EL RESUMEN FILTRADO POR UN MEDIO DE PAGO (19-10-2026, re-auditoría).
 *
 * Con "Paga con dos" una venta de $12.000 se paga $5.000 en efectivo y $7.000
 * con débito, y aparece en los dos filtros: está bien que la tabla la muestre
 * en los dos. Lo que estaba mal era la cifra de arriba, que sumaba la venta
 * ENTERA en cada medio: "¿cuánto entró por débito?" contestaba $12.000, y
 * sumando los dos filtros el día daba más de lo que se vendió.
 *
 * Ahora cada venta aporta la PARTE pagada con ese medio: su total (menos lo
 * devuelto con notas de crédito, igual que sin filtro) por la fracción de lo
 * cobrado que entró con ese medio. Una venta pagada con un solo medio aporta su
 * total entero, así que para ella nada cambia. La cantidad sigue siendo cuántas
 * ventas tocó ese medio, que es lo que lista la tabla.
 */
function consultaConMedio(donde: string, medio: string): string {
  return `WITH totales AS (${totalesPorDocumento(donde)}),
       acreditado AS (
         SELECT nc.comprobante_id AS id,
                sum(CASE WHEN l.precio_unitario_bruto IS NOT NULL
                         THEN round(l.precio_unitario_bruto * l.cantidad) - COALESCE(l.descuento, 0)
                         ELSE round(l.precio_unitario * l.cantidad)
                    END) AS monto
           FROM notas_credito nc
           JOIN lineas_venta l
             ON l.documento_id = nc.id AND l.documento_tipo = 'nota_credito'
           JOIN comprobantes_venta c ON c.id = nc.comprobante_id
          WHERE nc.tenant_id = $1
            AND nc.estado IN ('emitida', 'congelada')
            AND ${donde}
          GROUP BY nc.comprobante_id
       ),
       pagado AS (
         SELECT im.venta_id AS id,
                sum(im.monto) FILTER (WHERE co.medio_pago = ${medio}) AS del_medio,
                sum(im.monto) AS todo
           FROM tesoreria_imputaciones_cobro im
           JOIN tesoreria_cobros co ON co.id = im.cobro_id
          WHERE co.estado = 'pagado'
            AND im.venta_id IN (SELECT c.id FROM comprobantes_venta c WHERE ${donde})
          GROUP BY im.venta_id
       )
     SELECT
       (SELECT count(*) FROM comprobantes_venta c WHERE ${donde})::bigint AS cantidad,
       COALESCE((
         SELECT sum(round((t.total - COALESCE(a.monto, 0))::numeric * p.del_medio / p.todo))
           FROM totales t
           JOIN pagado p ON p.id = t.id AND p.todo > 0
           LEFT JOIN acreditado a ON a.id = t.id
       ), 0)::bigint AS monto`;
}

@Injectable()
export class ResumenVentasQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async delFiltro(filtro: FiltroComprobantes = {}): Promise<ResumenDeVentas> {
    const parametros: unknown[] = [TenantContext.currentTenantId()];
    const condiciones = ['c.tenant_id = $1'];
    // `split/join` y no `replace`: `replace` con un string cambia SOLO la
    // primera aparición, y la condición del buscador nombra su parámetro ocho
    // veces. Con una sola reemplazada, las otras siete quedaban como el texto
    // literal "$N" y Postgres rechazaba la consulta entera.
    const agregar = (sql: string, valor: unknown) => {
      parametros.push(valor);
      condiciones.push(sql.split('$N').join(`$${parametros.length}`));
    };

    const local = SucursalContext.filtro();
    if (local !== null) agregar('c.sucursal_id = $N', local);
    if (filtro.desde !== undefined) agregar('c.fecha >= $N', filtro.desde);
    if (filtro.hasta !== undefined) agregar('c.fecha <= $N', filtro.hasta);
    // Sin estados en el filtro, la pregunta es "cuánto vendí": los vigentes.
    const estados =
      filtro.estados !== undefined && filtro.estados.length > 0 ? filtro.estados : ESTADOS_VIGENTES;
    agregar('c.estado = ANY($N::text[])', estados);
    // El buscador, con el MISMO criterio que el listado. Los tres números de
    // arriba tienen que hablar de las mismas ventas que la tabla de abajo.
    const buscado = textoDeBusqueda(filtro.busca);
    if (buscado !== null) agregar(condicionDeBusqueda('c', '$N'), buscado);
    const { medioPago, vendedorId } = normalizarFiltro(filtro);
    if (medioPago !== undefined) agregar(condicionDeMedioPago('c', '$N'), medioPago);
    // Dónde quedó el medio entre los parámetros: lo usa la parte de la venta
    // pagada con él (ver `parteDelMedio`).
    const parametroDelMedio = medioPago !== undefined && medioPago !== 'fiado' ? `$${parametros.length}` : null;
    if (vendedorId !== undefined) agregar(condicionDeVendedor('c', '$N'), vendedorId);
    // `limite` y `offset` se ignoran a propósito: la pregunta es cuánto suma el
    // filtro ENTERO, no la página.
    const donde = condiciones.join(' AND ');

    const filas: Array<{ cantidad: string; monto: string }> = await this.dataSource.query(
      parametroDelMedio !== null
        ? consultaConMedio(donde, parametroDelMedio)
        : `SELECT
         (SELECT count(*) FROM comprobantes_venta c WHERE ${donde})::bigint AS cantidad,
         (COALESCE((
           SELECT sum(d.bruto + d.exento + d.gravado + round(d.gravado * 0.19))
             FROM (
               SELECT
                 -- Línea a precio de góndola: el bruto ES lo que suma al total
                 -- (su neto y su IVA se derivan de él y vuelven a dar el bruto).
                 COALESCE(sum(CASE WHEN l.precio_unitario_bruto IS NOT NULL
                                   THEN ${comoRedondeaElDominio('l.precio_unitario_bruto', 'l.cantidad')} - COALESCE(l.descuento, 0)
                                   ELSE 0 END), 0) AS bruto,
                 -- Línea en modo neto (legacy) exenta: suma tal cual.
                 COALESCE(sum(CASE WHEN l.precio_unitario_bruto IS NULL AND l.tasa_iva = '0'
                                   THEN ${comoRedondeaElDominio('l.precio_unitario', 'l.cantidad')}
                                   ELSE 0 END), 0) AS exento,
                 -- Línea en modo neto gravada: el IVA se calcula sobre la suma
                 -- del documento, no línea por línea (TotalesComprobante).
                 COALESCE(sum(CASE WHEN l.precio_unitario_bruto IS NULL AND l.tasa_iva <> '0'
                                   THEN ${comoRedondeaElDominio('l.precio_unitario', 'l.cantidad')}
                                   ELSE 0 END), 0) AS gravado
               FROM lineas_venta l
               JOIN comprobantes_venta c
                 ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
              WHERE ${donde}
              GROUP BY l.documento_id
             ) d
         ), 0)
         -
         -- Lo devuelto con notas de crédito, misma cuenta que AcreditadoPorVentaQuery
         -- (de ahí sale el "acreditado" de cada fila del listado, así que el
         -- redondeo tiene que ser el de ESA consulta y no el del dominio).
         COALESCE((
           SELECT sum(CASE WHEN l.precio_unitario_bruto IS NOT NULL
                           THEN round(l.precio_unitario_bruto * l.cantidad) - COALESCE(l.descuento, 0)
                           ELSE round(l.precio_unitario * l.cantidad)
                      END)
             FROM notas_credito nc
             JOIN lineas_venta l
               ON l.documento_id = nc.id AND l.documento_tipo = 'nota_credito'
             JOIN comprobantes_venta c ON c.id = nc.comprobante_id
            WHERE nc.tenant_id = $1
              AND nc.estado IN ('emitida', 'congelada')
              AND ${donde}
         ), 0))::bigint AS monto`,
      parametros,
    );

    const [fila] = filas;
    return {
      cantidad: Number(fila.cantidad),
      monto: Number(fila.monto),
      busca: filtro.busca?.trim() || null,
      // Como `busca`: devuelve lo que aplicó, para que la pantalla sepa que se
      // entendió. Solo cuando vino, así la respuesta de siempre no cambia.
      ...(medioPago !== undefined ? { medioPago } : {}),
      ...(vendedorId !== undefined ? { vendedorId } : {}),
    };
  }
}
