import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import {
  COLUMNAS_DE_LINEA,
  TOTAL_DEL_DOCUMENTO,
} from '@shared/infrastructure/persistence/sql/totales-de-linea.sql';

export interface FilaLibroVentas {
  fecha: string;
  /** 'boleta', 'factura', 'nota_credito' o 'nota_debito'. */
  tipoDocumento: string;
  folio: number | null;
  numero: number | null;
  rutReceptor: string | null;
  razonSocial: string | null;
  neto: number;
  exento: number;
  iva: number;
  total: number;
  anulada: boolean;
  /**
   * El estado del documento ('emitida', 'congelada', 'anulada', 'rechazada').
   * Lo usa el resumen para el contador: una venta que el SII rechazó toma folio
   * y va al libro, pero no suma IVA débito.
   */
  estado: string;
  /**
   * LA NOTA QUE TOMÓ NÚMERO PERO NUNCA LLEGÓ A SER DOCUMENTO ANTE EL SII (sin
   * folio): va al libro para que se vea, pero para el SII no existe y no le
   * resta IVA a nadie. Solo las notas: una venta sin folio es otra cosa.
   */
  sinDocumentoSii: boolean;
  /**
   * El código del documento ante el SII (39 boleta, 41 boleta exenta, 33
   * factura, 34 factura exenta, 61 nota de crédito, 56 nota de débito), o
   * `null` si no tiene documento. El contador declara cada uno por separado.
   */
  tipoDte: number | null;
}

/** Cada tipo de documento, en el orden en que va dentro del mismo día. */
const ORDEN_DEL_TIPO = `CASE tipo_documento WHEN 'nota_credito' THEN 2 WHEN 'nota_debito' THEN 3 ELSE 1 END`;

/**
 * El libro de ventas del período, documento por documento.
 *
 * Es lo que el contador pide todos los meses. Va en el orden en que él lo lee:
 * por fecha y después por número, que es como se declara.
 *
 * LAS ANULADAS SE INCLUYEN, marcadas: el SII exige que el folio anulado
 * aparezca (un salto de numeración sin explicación es un problema). Por eso no
 * se filtran como en los reportes de gestión, donde una venta anulada no es
 * plata que entró.
 *
 * NO filtra por local cuando se mira el consolidado, y sí cuando se está parado
 * en uno: los dos casos son legítimos. El contador normalmente quiere el
 * negocio entero, porque el libro es del RUT.
 *
 * EL NETO Y EL IVA SALEN DE LA CUENTA DEL DOMINIO, la misma de
 * `@shared/infrastructure/persistence/sql/totales-de-linea.sql` que usan
 * Reportes y el arqueo de caja. Acá importa el doble que en el resto: este
 * documento es el que el contador declara, así que el IVA débito que informa
 * tiene que ser peso a peso el de las boletas emitidas. Para las ventas de hoy
 * —a precio de góndola y en unidades enteras— la cuenta da exactamente lo mismo
 * que la fórmula que estaba escrita acá adentro; lo que cambia es que ya no
 * puede desviarse de las ventas sin que los tests lo griten.
 *
 * LAS NOTAS DE CRÉDITO Y DE DÉBITO VAN EN EL LIBRO, con su folio. Antes no
 * estaban: el negocio que devolvía $50.000 con una nota de crédito le pasaba al
 * contador un libro con el IVA de esa venta entero, y declaraba IVA débito de
 * más. La nota de crédito va con signo negativo (resta), la de débito positivo
 * (suma), que es como se declaran. Las dos llevan el RUT y la razón social de
 * la venta que corrigen, y se cuentan desde el local donde se hicieron.
 */
@Injectable()
export class LibroVentasQuery {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  async filas(desde: Date, hasta: Date): Promise<FilaLibroVentas[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, desde, hasta, this.ambiente.actual().nombre];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      // El neto y el IVA se derivan por línea, no del documento: la tabla de
      // comprobantes no guarda totales (los calcula el dominio). El exento se
      // separa porque el libro lo declara aparte del gravado.
      `WITH lineas AS (
         SELECT c.id,
                c.fecha,
                c.tipo_documento,
                -- EL FOLIO ES EL QUE FISCAL ASIGNÓ AL EMITIR, el mismo que
                -- lleva el papel. La venta recién lo guarda cuando el SII
                -- acepta, y hasta entonces el libro caía al número interno y
                -- el contador leía folio 1, 2, 3 donde la boleta dice 801.
                -- Una venta tiene un solo documento (índice único por tenant y
                -- origen), así que el LEFT JOIN no duplica filas.
                COALESCE(c.folio, dt.folio) AS folio,
                dt.tipo_dte,
                c.correlativo,
                c.estado,
                c.receptor,
                l.tasa_iva,
                ${COLUMNAS_DE_LINEA('l')}
           FROM comprobantes_venta c
           JOIN lineas_venta l
             ON l.documento_id = c.id AND l.documento_tipo = 'comprobante'
           LEFT JOIN documentos_tributarios dt
             ON dt.tenant_id = c.tenant_id AND dt.documento_origen_id = c.id
          WHERE c.tenant_id = $1
            -- Lo que entra al libro es lo que LLEGÓ A SER un documento, o sea
            -- lo que tomó número. Un borrador que se descartó nunca existió
            -- para el SII, aunque su fila quede en estado 'anulada'.
            AND (c.correlativo IS NOT NULL OR c.folio IS NOT NULL)
            -- EL COMPROBANTE INTERNO NO VA AL LIBRO. Existe para el comercio
            -- que emite sus documentos en OTRO sistema: Gestio registra la
            -- venta (mueve stock y caja) pero no manda nada al SII. Toma
            -- correlativo igual, así que sin este filtro entraba al libro y el
            -- negocio le declaraba al contador IVA débito por documentos que
            -- para el SII nunca existieron: pagaba IVA de más y el libro no
            -- cuadraba contra lo que el SII tiene registrado.
            AND c.tipo_documento <> 'ticket'
            AND c.fecha >= $2 AND c.fecha <= $3
            -- SOLO LO DEL SII EN QUE SE ESTÁ EMITIENDO. Un documento timbrado
            -- en el otro ambiente (el de pruebas, mientras se emitía en
            -- simulado o en certificación) no existe para el SII de verdad, y
            -- su IVA no se declara. Sin documento todavía, o con uno de antes
            -- de que se guardara el ambiente (NULL), la venta sigue entrando:
            -- sacarla le haría declarar al negocio IVA de menos.
            AND (dt.ambiente IS NULL OR dt.ambiente = $4)
            ${local !== null ? 'AND c.sucursal_id = $5' : ''}
       ),
       -- Las notas, con las mismas cuentas por línea. El receptor es el de la
       -- venta que corrigen; el folio, el que fiscal le asignó a la nota.
       lineas_de_notas AS (
         SELECT n.id,
                n.fecha,
                n.tipo AS tipo_documento,
                COALESCE(n.folio, dt.folio) AS folio,
                dt.tipo_dte,
                n.correlativo,
                n.estado,
                c.receptor,
                l.tasa_iva,
                ${COLUMNAS_DE_LINEA('l')}
           FROM (
                  SELECT id, tenant_id, sucursal_id, comprobante_id, fecha, estado, correlativo, folio,
                         'nota_credito' AS tipo
                    FROM notas_credito
                  UNION ALL
                  SELECT id, tenant_id, sucursal_id, comprobante_id, fecha, estado, correlativo, folio,
                         'nota_debito' AS tipo
                    FROM notas_debito
                ) n
           JOIN comprobantes_venta c ON c.id = n.comprobante_id AND c.tenant_id = n.tenant_id
           JOIN lineas_venta l ON l.documento_id = n.id AND l.documento_tipo = n.tipo
           LEFT JOIN documentos_tributarios dt
             ON dt.tenant_id = n.tenant_id AND dt.documento_origen_id = n.id
          WHERE n.tenant_id = $1
            -- Igual que las ventas: entra lo que tomó número, nunca un borrador.
            AND (n.correlativo IS NOT NULL OR n.folio IS NOT NULL)
            -- La nota de un comprobante interno tampoco existe para el SII.
            AND c.tipo_documento <> 'ticket'
            AND n.fecha >= $2 AND n.fecha <= $3
            AND (dt.ambiente IS NULL OR dt.ambiente = $4)
            ${local !== null ? 'AND n.sucursal_id = $5' : ''}
       ),
       documentos AS (
         SELECT lineas.*, 1 AS signo FROM lineas
         UNION ALL
         SELECT lineas_de_notas.*, CASE WHEN tipo_documento = 'nota_credito' THEN -1 ELSE 1 END AS signo
           FROM lineas_de_notas
       )
       SELECT to_char(fecha AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS fecha,
              tipo_documento AS "tipoDocumento",
              folio,
              correlativo AS numero,
              receptor->>'rut' AS "rutReceptor",
              receptor->>'razonSocial' AS "razonSocial",
              (signo * COALESCE(sum(neto_de_linea) FILTER (WHERE tasa_iva <> '0'), 0))::int AS neto,
              (signo * COALESCE(sum(neto_de_linea) FILTER (WHERE tasa_iva = '0'), 0))::int AS exento,
              -- El IVA se saca por diferencia y no sumando el de cada línea, para
              -- que neto + exento + IVA cierre EXACTO contra el total: el libro
              -- que no cuadra consigo mismo es el que el contador rebota.
              (signo * (${TOTAL_DEL_DOCUMENTO} - COALESCE(sum(neto_de_linea), 0)))::int AS iva,
              (signo * ${TOTAL_DEL_DOCUMENTO})::int AS total,
              bool_or(estado = 'anulada') AS anulada,
              min(estado) AS estado,
              (tipo_documento IN ('nota_credito', 'nota_debito') AND folio IS NULL) AS "sinDocumentoSii",
              tipo_dte AS "tipoDte"
         FROM documentos
        GROUP BY id, fecha, tipo_documento, folio, tipo_dte, correlativo, receptor, signo
        ORDER BY 1, ${ORDEN_DEL_TIPO}, numero`,
      params,
    );
  }
}
