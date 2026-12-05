import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  BandejaDeVentasSinCobro,
  PREFIJO_COBRADA_EN_SU_DIA,
  VentaSinCobro,
  VentasSinCobroPort,
} from '../../../application/ports/ventas-sin-cobro.port';

/**
 * Lo que dice la bitácora cuando un administrador deja una venta para anular.
 * Es la clave que escribe el `@Auditar` de `VentasSinCobroController`.
 */
export const QUE_SE_ANULA = 'venta-sin-cobro.se-anula';

/** Tope de filas: la bandeja es para resolver de a una, no un informe. Los totales cuentan todas. */
const LIMITE = 300;

interface Fila {
  venta_id: string;
  tipo_documento: string;
  correlativo: number | null;
  folio: number | null;
  fecha: Date;
  sucursal_id: string;
  cliente_id: string;
  vendedor: string | null;
  total: string;
  cobrado: string;
  del_turno_abierto: boolean;
  se_anula_por: string | null;
  se_anula_el: Date | null;
  se_anula_motivo: string | null;
  cantidad: string | null;
  pendiente_total: string | null;
}

/**
 * LAS VENTAS AL CONTADO EMITIDAS QUE NO TIENEN SU PLATA, leídas por SQL.
 *
 * Mismo cálculo que `SaldoPendienteVentaQuery`, al revés: aquella parte de una
 * venta y pregunta cuánto le falta; esta parte del negocio y pregunta a cuáles
 * les falta. Lo que la venta vale sale del CARGO que dejó al emitirse en la
 * cuenta corriente de su cliente (Consumidor final, casi siempre), y lo que
 * entró, de las imputaciones de los cobros PAGADOS: un cobro anulado devolvió
 * su plata y la venta vuelve a aparecer. También cuenta como entrado el abono
 * que deja un administrador cuando la venta se cobró en su día
 * (`en-su-dia:{venta}`, 29-11-2026): esa plata entró a la caja de ese turno.
 *
 * Se leen tablas de otros módulos, igual que el arqueo: la venta de
 * `comprobantes_venta` y sus notas de `notas_credito` (ventas), el nombre de
 * quien vendió de `identidad_usuarios` y la constancia de anulación de
 * `identidad_auditoria` (la bitácora ES la constancia: queda con quién, cuándo
 * y por qué, y no se puede borrar).
 *
 * Quedan fuera:
 *  - el fiado (`credito`) y lo regalado (`sin_costo`): no se espera plata;
 *  - el borrador, la anulada y la rechazada por el SII: no son una venta;
 *  - la que ya tiene una nota de crédito emitida: esa nota es su salida;
 *  - la factura de una guía (`remito_origen_id`): su plata entra en el
 *    reparto, al rendir la ruta, como movimiento de caja y no contra ella;
 *  - la venta de un pedido cuya parada quedó ENTREGADA CON COBRO en una ruta
 *    todavía sin rendir (`despacho_pedidos` + `despacho_rutas_paradas` +
 *    `despacho_rutas`): ese cobro entra al cerrar la ruta, imputado a esa
 *    venta (`CerrarRutaUseCase`). Mientras el camión anda afuera no es deuda,
 *    y cobrarla desde aquí la haría entrar dos veces. Rendida la ruta, si algo
 *    quedó sin cobrar, aparece como cualquier otra.
 *
 *    Solo esa parada: la que quedó "no estaba", "rechazó" o sin cobro, o la
 *    que sigue por entregar, no trae plata al rendir. Una ruta vieja que nadie
 *    cerró con el pedido "no estaba", o una venta de mostrador puesta a mano a
 *    un pedido que va en una ruta, no pueden esconder la deuda.
 *
 * (Hallazgo A de la revisión del 30-11, y 1.3 del ciclo del 01-12.)
 */
@Injectable()
export class VentasSinCobroQuery implements VentasSinCobroPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(): Promise<BandejaDeVentasSinCobro> {
    const filas = await this.consultar(null);
    return {
      ventas: filas.map(aVenta),
      cantidad: Number(filas[0]?.cantidad ?? 0),
      pendiente: Number(filas[0]?.pendiente_total ?? 0),
    };
  }

  async buscar(ventaId: string): Promise<VentaSinCobro | null> {
    const fila = (await this.consultar(ventaId))[0];
    return fila === undefined ? null : aVenta(fila);
  }

  async delTurno(cierreId: string): ReturnType<VentasSinCobroPort['delTurno']> {
    // El local del turno, no el de la sesión: el administrador cierra desde el
    // consolidado. Los turnos viejos sin local heredan el de su caja, como al
    // reabrir (`TypeormCierreCajaRepository`).
    const [turno]: Array<{ local: string | null }> = await this.dataSource.query(
      `SELECT COALESCE(c.sucursal_id, cu.sucursal_id) AS local
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
        WHERE c.id = $1 AND c.tenant_id = $2`,
      [cierreId, TenantContext.currentTenantId()],
    );
    if (turno?.local == null) return { cantidad: 0, pendiente: 0 };
    // La misma lista que la bandeja, y el mismo filtro que `frenoDelCierre` del
    // front: del turno abierto de ese local y sin constancia de anulación.
    // Vienen de la más nueva a la más vieja, así que las del turno van primero
    // aunque la lista llegue al tope.
    const delTurno = (await this.consultar(null, turno.local))
      .map(aVenta)
      .filter((v) => v.delTurnoAbierto && v.seAnula === null);
    return { cantidad: delTurno.length, pendiente: delTurno.reduce((s, v) => s + v.pendiente, 0) };
  }

  private consultar(ventaId: string | null, sucursal: string | null = SucursalContext.filtro()): Promise<Fila[]> {
    // `$3`: una venta, o todas. Un id que no es uuid no es ninguna venta.
    if (ventaId !== null && !ES_UUID.test(ventaId)) return Promise.resolve([]);
    return this.dataSource.query(
      `WITH cargado AS (
         SELECT m.referencia_id AS venta_id, SUM(m.monto) AS monto
           FROM tesoreria_movimientos_cta_cte m
          WHERE m.tenant_id = $1 AND m.origen = 'venta' AND m.tipo = 'cargo'
          GROUP BY m.referencia_id
       ),
       imputado AS (
         SELECT i.venta_id, SUM(i.monto) AS monto
           FROM tesoreria_imputaciones_cobro i
           JOIN tesoreria_cobros c ON c.id = i.cobro_id
          WHERE c.tenant_id = $1 AND c.estado = 'pagado'
          GROUP BY i.venta_id
       ),
       en_su_dia AS (
         -- La venta que un administrador dejó como cobrada en su día: el abono
         -- con su referencia en la cuenta del cliente (29-11-2026).
         SELECT substring(m.referencia_id FROM ${PREFIJO_COBRADA_EN_SU_DIA.length + 1}) AS venta_id, SUM(m.monto) AS monto
           FROM tesoreria_movimientos_cta_cte m
          WHERE m.tenant_id = $1 AND m.tipo = 'abono' AND m.referencia_id LIKE '${PREFIJO_COBRADA_EN_SU_DIA}%'
          GROUP BY m.referencia_id
       ),
       pendientes AS (
         SELECT cv.id AS venta_id, cv.tipo_documento, cv.correlativo, cv.folio, cv.fecha,
                cv.sucursal_id, cv.cliente_id, cv.usuario_id,
                ca.monto AS total, COALESCE(im.monto, 0) + COALESCE(sd.monto, 0) AS cobrado,
                EXISTS (
                  SELECT 1 FROM tesoreria_cierres_caja t
                   WHERE t.tenant_id = cv.tenant_id AND t.estado = 'abierto'
                     AND t.sucursal_id = cv.sucursal_id AND t.fecha <= cv.fecha
                ) AS del_turno_abierto
           FROM comprobantes_venta cv
           JOIN cargado ca ON ca.venta_id = cv.id::text
           LEFT JOIN imputado im ON im.venta_id = cv.id
           LEFT JOIN en_su_dia sd ON sd.venta_id = cv.id::text
          WHERE cv.tenant_id = $1
            AND cv.forma_pago = 'contado'
            AND cv.estado IN ('emitida', 'congelada')
            AND ($2::uuid IS NULL OR cv.sucursal_id = $2::uuid)
            AND ($3::uuid IS NULL OR cv.id = $3::uuid)
            AND ca.monto - COALESCE(im.monto, 0) - COALESCE(sd.monto, 0) > 0
            AND cv.remito_origen_id IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM notas_credito nc
               WHERE nc.tenant_id = cv.tenant_id AND nc.comprobante_id = cv.id
                 AND nc.estado IN ('emitida', 'congelada')
            )
            AND NOT EXISTS (
              SELECT 1 FROM despacho_pedidos dp
                JOIN despacho_rutas_paradas rp ON rp.pedido_id = dp.id
                JOIN despacho_rutas r ON r.id = rp.ruta_id
               WHERE dp.tenant_id = cv.tenant_id AND dp.documento_id = cv.id
                 AND r.tenant_id = cv.tenant_id AND r.estado <> 'cerrada'
                 AND rp.estado = 'entregada' AND rp.cobrado IS NOT NULL
            )
       )
       SELECT p.venta_id, p.tipo_documento, p.correlativo, p.folio, p.fecha, p.sucursal_id, p.cliente_id,
              COALESCE(NULLIF(TRIM(u.nombre), ''), u.username) AS vendedor,
              p.total, p.cobrado, p.del_turno_abierto,
              a.usuario_nombre AS se_anula_por, a.occurred_on AS se_anula_el, a.datos->>'motivo' AS se_anula_motivo,
              COUNT(*) FILTER (WHERE a.id IS NULL) OVER () AS cantidad,
              SUM(p.total - p.cobrado) FILTER (WHERE a.id IS NULL) OVER () AS pendiente_total
         FROM pendientes p
         LEFT JOIN identidad_usuarios u ON u.tenant_id = $1 AND u.id = p.usuario_id
         LEFT JOIN LATERAL (
           SELECT b.id, b.usuario_nombre, b.occurred_on, b.datos
             FROM identidad_auditoria b
            WHERE b.tenant_id = $1 AND b.entidad = 'venta' AND b.objeto_id = p.venta_id::text AND b.que = $4
            ORDER BY b.occurred_on DESC
            LIMIT 1
         ) a ON true
        ORDER BY p.fecha DESC, p.venta_id
        LIMIT ${LIMITE}`,
      [TenantContext.currentTenantId(), sucursal, ventaId, QUE_SE_ANULA],
    );
  }
}

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function aVenta(fila: Fila): VentaSinCobro {
  const total = Number(fila.total);
  const cobrado = Number(fila.cobrado);
  return {
    ventaId: fila.venta_id,
    tipoDocumento: fila.tipo_documento,
    correlativo: fila.correlativo,
    folio: fila.folio,
    fecha: new Date(fila.fecha),
    sucursalId: fila.sucursal_id,
    clienteId: fila.cliente_id,
    vendedor: fila.vendedor,
    total,
    cobrado,
    pendiente: total - cobrado,
    delTurnoAbierto: fila.del_turno_abierto === true,
    seAnula:
      fila.se_anula_el === null
        ? null
        : { por: fila.se_anula_por, el: new Date(fila.se_anula_el), motivo: fila.se_anula_motivo ?? '' },
  };
}
