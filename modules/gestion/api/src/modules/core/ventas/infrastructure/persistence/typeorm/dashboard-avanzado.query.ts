import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { relojDelNegocioSql } from '@shared/infrastructure/persistence/sql/dia-del-negocio.sql';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  COLUMNAS_DE_LINEA,
  devueltoDeLaVenta,
  TOTAL_DEL_DOCUMENTO,
} from '@shared/infrastructure/persistence/sql/totales-de-linea.sql';

export interface ComparacionPeriodo {
  /** Lo vendido en el período pedido. */
  actual: number;
  /** Lo vendido en el período INMEDIATAMENTE anterior, del mismo largo. */
  anterior: number;
  documentosActual: number;
  documentosAnterior: number;
  /** Variación porcentual redondeada. `null` si el período anterior fue cero. */
  variacion: number | null;
}

export interface VentaPorHora {
  /** 0 a 23, en hora de Chile. */
  hora: number;
  total: number;
  documentos: number;
}

export interface VentaPorDiaSemana {
  /** 0 = domingo … 6 = sábado, en día de Chile. */
  dia: number;
  total: number;
  documentos: number;
}

export interface VentaPorVendedor {
  usuarioId: string | null;
  nombre: string;
  total: number;
  documentos: number;
}

export interface ClienteDormido {
  clienteId: string;
  nombre: string;
  /** Cuándo compró por última vez. */
  ultimaCompra: string;
  /** Cuántos días hace. */
  diasSinComprar: number;
  /** Cuánto compró en total: sirve para saber a cuál vale la pena llamar. */
  totalHistorico: number;
}

/**
 * El detalle que el dueño mira para DECIDIR, no para controlar el día.
 *
 * Es lo que separa "cuánto vendí" —que ya está en el Resumen y en Reportes— de
 * "qué hago con eso": si estoy vendiendo más o menos que antes, a qué hora y qué
 * días conviene tener gente, quién vende, y a qué cliente hay que llamar porque
 * dejó de venir.
 *
 * Todo sale de datos que YA EXISTEN. No hace falta que el comerciante cargue
 * nada nuevo, que es la única forma de que un tablero se use: el que pide datos
 * extra queda vacío a la semana.
 *
 * Respeta el local activo, como todo el resto. Y cuenta las ventas EMITIDAS y
 * las CONGELADAS (aceptadas por el SII): con solo 'emitida', cada boleta se
 * borraba del tablero apenas el SII la aceptaba.
 *
 * LO DEVUELTO SE RESTA DE CADA VENTA (28-11-2026), como en el Resumen y en Mis
 * ventas (`devueltoDeLaVenta`): "Cómo vienes", "Quién vende" y "Qué días"
 * sumaban lo vendido sin restar las notas de crédito. Los clientes dormidos no:
 * ahí la pregunta es cuándo compró por última vez.
 *
 * TODOS LOS TOTALES SE ARMAN IGUAL: un CTE de líneas con la cuenta del dominio
 * (`@shared/infrastructure/persistence/sql/totales-de-linea.sql`, la misma que
 * usan Reportes, el libro de ventas y el arqueo de caja) y después la suma por
 * documento, que es donde el dominio agrega el IVA de las líneas cargadas en
 * modo neto. Antes cada consulta escribía su propia fórmula acá adentro, cinco
 * veces.
 */
@Injectable()
export class DashboardAvanzadoQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private filtroLocal(indice: number): { sql: string; local: string | null } {
    const local = SucursalContext.filtro();
    return { sql: local !== null ? `AND c.sucursal_id = $${indice}` : '', local };
  }

  /**
   * Contra el período anterior del MISMO LARGO.
   *
   * Comparar julio contra junio cuando el usuario pidió "del 1 al 10" sería
   * comparar diez días contra treinta y decir que se desplomó. El anterior se
   * calcula corriendo la ventana hacia atrás su propia duración.
   */
  async comparacion(desde: Date, hasta: Date): Promise<ComparacionPeriodo> {
    const duracion = hasta.getTime() - desde.getTime();
    const desdeAnterior = new Date(desde.getTime() - duracion);
    const [actual, anterior] = await Promise.all([
      this.totalDe(desde, hasta),
      this.totalDe(desdeAnterior, desde),
    ]);
    return {
      actual: actual.total,
      anterior: anterior.total,
      documentosActual: actual.documentos,
      documentosAnterior: anterior.documentos,
      // Sin base no hay porcentaje: dividir por cero daría "infinito por ciento",
      // que no le dice nada a nadie.
      variacion:
        anterior.total === 0
          ? null
          : Math.round(((actual.total - anterior.total) / anterior.total) * 100),
    };
  }

  private async totalDe(desde: Date, hasta: Date): Promise<{ total: number; documentos: number }> {
    const tenantId = TenantContext.currentTenantId();
    const { sql, local } = this.filtroLocal(4);
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    const [fila] = await this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id AS documento_id, ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha < $3 ${sql}
       ),
       por_documento AS (
         SELECT ${TOTAL_DEL_DOCUMENTO} - ${devueltoDeLaVenta('lineas.documento_id')} AS total
           FROM lineas
          GROUP BY documento_id
       )
       SELECT COALESCE((SELECT sum(total) FROM por_documento), 0)::int AS total,
              (SELECT count(*)::int FROM por_documento) AS documentos`,
      params,
    );
    return fila;
  }

  /**
   * A qué hora del día se vende.
   *
   * Es el dato que decide a qué hora poner gente y a qué hora cerrar. La hora se
   * saca en zona horaria de Chile: en UTC el turno de la tarde aparecería de
   * madrugada.
   */
  async porHora(desde: Date, hasta: Date): Promise<VentaPorHora[]> {
    const tenantId = TenantContext.currentTenantId();
    const { sql, local } = this.filtroLocal(4);
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id AS documento_id,
                extract(hour FROM c.fecha AT TIME ZONE 'America/Santiago')::int AS hora,
                ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3 ${sql}
       ),
       por_documento AS (
         SELECT hora, ${TOTAL_DEL_DOCUMENTO} - ${devueltoDeLaVenta('lineas.documento_id')} AS total
           FROM lineas
          GROUP BY documento_id, hora
       )
       SELECT hora,
              COALESCE(sum(total), 0)::int AS total,
              count(*)::int AS documentos
         FROM por_documento
        GROUP BY hora
        ORDER BY hora`,
      params,
    );
  }

  /**
   * Qué días de la semana se vende.
   *
   * Es el par de "a qué hora": una cosa es el turno del día y otra es qué días
   * abrir o reforzar. Un almacén que factura el triple los viernes no puede
   * tener la misma gente el martes.
   */
  async porDiaSemana(desde: Date, hasta: Date): Promise<VentaPorDiaSemana[]> {
    const tenantId = TenantContext.currentTenantId();
    const { sql, local } = this.filtroLocal(4);
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id AS documento_id,
                extract(dow FROM ${relojDelNegocioSql('c.fecha', '$1')})::int AS dia,
                ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3 ${sql}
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
   * Quién vendió cuánto.
   *
   * Las ventas sin usuario (las que entraron por un proceso automático) se
   * agrupan aparte en vez de esconderse: si no, los totales por vendedor no
   * sumarían el total del negocio y nadie entendería la diferencia.
   */
  async porVendedor(desde: Date, hasta: Date): Promise<VentaPorVendedor[]> {
    const tenantId = TenantContext.currentTenantId();
    const { sql, local } = this.filtroLocal(4);
    const params: unknown[] = [tenantId, desde, hasta];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id AS documento_id,
                c.usuario_id,
                COALESCE(u.nombre, u.username, 'Sin vendedor') AS nombre,
                ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
           LEFT JOIN identidad_usuarios u ON u.id = c.usuario_id
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            AND c.fecha >= $2 AND c.fecha <= $3 ${sql}
       ),
       por_documento AS (
         SELECT usuario_id, nombre, ${TOTAL_DEL_DOCUMENTO} - ${devueltoDeLaVenta('lineas.documento_id')} AS total
           FROM lineas
          GROUP BY documento_id, usuario_id, nombre
       )
       SELECT usuario_id AS "usuarioId",
              nombre,
              COALESCE(sum(total), 0)::int AS total,
              count(*)::int AS documentos
         FROM por_documento
        GROUP BY usuario_id, nombre
        ORDER BY total DESC`,
      params,
    );
  }

  /**
   * Clientes que compraban y dejaron de venir.
   *
   * Es la lista de a quién llamar, y por eso trae cuánto compró en total: no es
   * lo mismo perder a uno que compraba una vez que al que sostenía el mes.
   *
   * Solo mira clientes IDENTIFICADOS: el consumidor final no se puede llamar.
   */
  async clientesDormidos(diasSinComprar: number, limite = 20): Promise<ClienteDormido[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId, diasSinComprar, limite];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `WITH lineas AS (
         SELECT c.id AS documento_id, c.cliente_id, c.fecha, ${COLUMNAS_DE_LINEA('l')}
           FROM lineas_venta l
           JOIN comprobantes_venta c
             ON c.id = l.documento_id AND l.documento_tipo = 'comprobante'
          WHERE c.tenant_id = $1 AND c.estado IN ('emitida', 'congelada')
            ${local !== null ? 'AND c.sucursal_id = $4' : ''}
       ),
       por_documento AS (
         SELECT documento_id, cliente_id, fecha, ${TOTAL_DEL_DOCUMENTO} AS total
           FROM lineas
          GROUP BY documento_id, cliente_id, fecha
       ),
       compras AS (
         SELECT cliente_id,
                max(fecha) AS ultima,
                sum(total) AS total
           FROM por_documento
          GROUP BY cliente_id
       )
       SELECT compras.cliente_id AS "clienteId",
              cl.nombre,
              to_char(compras.ultima AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS "ultimaCompra",
              (now()::date - compras.ultima::date)::int AS "diasSinComprar",
              compras.total::int AS "totalHistorico"
         FROM compras
         JOIN clientes_clientes cl ON cl.id = compras.cliente_id
        WHERE (now()::date - compras.ultima::date) >= $2
          AND cl.es_consumidor_final = false
        ORDER BY compras.total DESC
        LIMIT $3`,
      params,
    );
  }
}
