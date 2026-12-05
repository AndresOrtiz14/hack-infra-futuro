import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { cobroDelLocal } from './cobro-del-local.sql';
import { ES_DEVOLUCION_A_LA_TARJETA } from './devolucion-a-la-tarjeta.sql';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  COLUMNAS_DE_LINEA,
  TOTAL_DEL_DOCUMENTO,
} from '@shared/infrastructure/persistence/sql/totales-de-linea.sql';
import { ArqueoCalculado, ArqueoDeCajaPort, CobradoPorMedio, CobroDelTurno } from '../../../application/ports/arqueo-de-caja.port';

/**
 * El cuadre calculado EN LA BASE, en dos consultas de agregación.
 *
 * Los movimientos salen del kardex de la cuenta (`tesoreria_movimientos_caja`)
 * sin filtrar por local: la cuenta es una sola y su cajón también. Las ventas
 * sí respetan el local activo de la sesión, porque el que cierra la caja del
 * local A no tiene por qué ver las ventas del B en su resumen.
 *
 * UNA SOLA FOTO (P2): las cuatro consultas corren dentro de una transacción
 * REPEATABLE READ, así que ven el MISMO instante de la base. Antes eran cuatro
 * `query()` sueltos, cada uno con su propio snapshot READ COMMITTED: un cobro
 * que entraba entre la primera consulta (kardex) y la tercera (cobros por
 * medio) aparecía en una mitad del arqueo y no en la otra, y el cierre quedaba
 * grabado con un descuadre que el cajero no cometió. `hasta` (el corte de
 * arriba, exclusivo) remata lo mismo del lado del tiempo: al cerrar, todo lo
 * posterior a la hora del cierre cae entero en el turno siguiente.
 *
 * LAS VENTAS REPLICAN LA MATEMÁTICA DEL DOMINIO (`TotalesComprobante`), y esa
 * cuenta ya no se escribe acá: sale de
 * `@shared/infrastructure/persistence/sql/totales-de-linea.sql`, el mismo
 * fragmento que usan los reportes y el libro de ventas. Antes cada consulta la
 * reescribía a su manera y el arqueo era el único que redondeaba por línea como
 * el dominio, así que con una balanza o un descuento la Caja y los Reportes
 * habrían mostrado cifras distintas por la misma venta. No se puede llamar al
 * módulo de ventas directo: ventas IMPORTA tesorería (por el medio de pago del
 * detalle), así que importarlo de vuelta arma el ciclo; el fragmento SQL vive
 * en shared justamente por eso.
 */
@Injectable()
export class ArqueoDeCajaQuery implements ArqueoDeCajaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async calcular(cuentaId: string, desde: Date, hasta?: Date | null, corteDelLocal?: Date | null): Promise<ArqueoCalculado> {
    const tenantId = TenantContext.currentTenantId();
    const sucursal = SucursalContext.filtro();
    const corte = hasta ?? null;
    // Las ventas y los cobros son del LOCAL: en un turno reabierto cuentan
    // hasta su cierre original, no lo de la caja que abrió después.
    const corteLocal = corteDelLocal != null && (corte === null || corteDelLocal < corte) ? corteDelLocal : corte;

    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      // El efectivo incluye el medio SIN declarar: apertura, ajustes manuales y
      // todo lo anterior a que existiera el dato son plata que sí está en el cajón.
      const [movimientos]: Array<Record<string, string | null>> = await manager.query(
        `SELECT
           COALESCE(SUM(delta) FILTER (WHERE delta > 0), 0) AS entradas,
           COALESCE(-SUM(delta) FILTER (WHERE delta < 0), 0) AS salidas,
           COALESCE(SUM(delta) FILTER (WHERE delta > 0 AND (medio_pago IS NULL OR medio_pago = 'efectivo')), 0) AS entradas_efectivo,
           COALESCE(-SUM(delta) FILTER (WHERE delta < 0 AND (medio_pago IS NULL OR medio_pago = 'efectivo')), 0) AS salidas_efectivo,
           COALESCE(SUM(delta) FILTER (WHERE delta > 0 AND medio_pago IS NOT NULL AND medio_pago <> 'efectivo'), 0) AS otros_medios,
           COALESCE(SUM(delta), 0) AS delta_total
         FROM tesoreria_movimientos_caja
         WHERE tenant_id = $1 AND cuenta_id = $2::uuid AND fecha >= $3
           AND ($4::timestamptz IS NULL OR fecha < $4)`,
        [tenantId, cuentaId, desde, corte],
      );

      const [ventas]: Array<{ total: string | null }> = await manager.query(
        `WITH lineas AS (
           SELECT l.documento_id, ${COLUMNAS_DE_LINEA('l')}
             FROM lineas_venta l
             JOIN comprobantes_venta c ON c.id = l.documento_id
            WHERE l.documento_tipo = 'comprobante'
              AND c.tenant_id = $1
              AND c.fecha >= $2
              AND ($4::timestamptz IS NULL OR c.fecha < $4)
              AND c.estado IN ('emitida', 'congelada')
              AND ($3::uuid IS NULL OR c.sucursal_id = $3::uuid)
         ),
         por_documento AS (
           SELECT ${TOTAL_DEL_DOCUMENTO} AS total
             FROM lineas
            GROUP BY documento_id
         )
         SELECT COALESCE((SELECT SUM(total) FROM por_documento), 0) AS total`,
        [tenantId, desde, sucursal, corteLocal],
      );

      // C2: LO COBRADO POR MEDIO EN EL TURNO, desde los cobros y no desde el
      // kardex de esta cuenta. Con C1 el débito ya no entra al cajón sino a
      // "Transbank por cobrar", así que mirar solo esta cuenta dejaría la
      // tarjeta en cero. Se cuentan los cobros pagados desde la apertura cuyo
      // destino es una cuenta del local activo, o una del negocio con la plata
      // entrada en este local (`cobroDelLocal`: el débito del Norte no es del
      // arqueo del Centro aunque los dos usen la misma máquina por cobrar).
      const cobros: Array<{ medio_pago: string; monto: string; cantidad: string }> = await manager.query(
        `SELECT medio_pago, COALESCE(SUM(monto), 0) AS monto, COALESCE(SUM(cantidad), 0) AS cantidad FROM (
         SELECT c.medio_pago,
                COALESCE(SUM(i.monto), 0) AS monto,
                COUNT(DISTINCT c.id) AS cantidad
           FROM tesoreria_cobros c
           JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
           JOIN tesoreria_cajas cu ON cu.id = c.cuenta_destino_id
          WHERE c.tenant_id = $1
            AND c.estado = 'pagado'
            AND COALESCE(c.fecha_pago, c.fecha) >= $2
            AND ($4::timestamptz IS NULL OR COALESCE(c.fecha_pago, c.fecha) < $4)
            AND ${cobroDelLocal('$3')}
          GROUP BY c.medio_pago
         UNION ALL
         -- EL ABONO DE UN ENCARGO CON TARJETA (24-10-2026) no es un cobro, pero
         -- se pasó por la máquina en este turno y está en el voucher. Al
         -- retirar, el cobro de la venta lo vuelve a incluir y su movimiento
         -- de vuelta lo descuenta: el voucher de ese día solo trae el saldo.
         SELECT m.medio_pago,
                SUM(m.delta) AS monto,
                COUNT(*) FILTER (WHERE m.delta > 0) AS cantidad
           FROM tesoreria_movimientos_caja m
           JOIN tesoreria_cajas cu ON cu.id = m.cuenta_id
          WHERE m.tenant_id = $1
            AND m.referencia_id LIKE 'encargo:%'
            AND m.medio_pago IN ('debito', 'credito', 'transferencia')
            AND m.fecha >= $2
            AND ($4::timestamptz IS NULL OR m.fecha < $4)
            AND ($3::uuid IS NULL OR cu.sucursal_id = $3::uuid
                 OR (cu.sucursal_id IS NULL AND (m.sucursal_id IS NULL OR m.sucursal_id = $3::uuid)))
          GROUP BY m.medio_pago
         UNION ALL
         -- LA DEVOLUCIÓN A LA TARJETA (S61) resta del turno en que se anuló en
         -- la máquina: sale en ese voucher y esa plata no va a llegar. No es un
         -- cobro, así que no suma a la cantidad.
         SELECT m.medio_pago,
                SUM(m.delta) AS monto,
                0 AS cantidad
           FROM tesoreria_movimientos_caja m
           JOIN tesoreria_cajas cu ON cu.id = m.cuenta_id
          WHERE m.tenant_id = $1
            AND ${ES_DEVOLUCION_A_LA_TARJETA}
            AND m.fecha >= $2
            AND ($4::timestamptz IS NULL OR m.fecha < $4)
            AND ($3::uuid IS NULL OR cu.sucursal_id = $3::uuid
                 OR (cu.sucursal_id IS NULL AND (m.sucursal_id IS NULL OR m.sucursal_id = $3::uuid)))
          GROUP BY m.medio_pago
         ) t
          GROUP BY medio_pago`,
        [tenantId, desde, sucursal, corteLocal],
      );

      // El detalle de los cobros que no fueron efectivo, uno por cobro, del más
      // viejo al más nuevo: es lo que el cajero coteja contra los comprobantes.
      const detalle: Array<{ id: string; medio_pago: string; fecha: Date; monto: string }> = await manager.query(
        `SELECT c.id,
                c.medio_pago,
                COALESCE(c.fecha_pago, c.fecha) AS fecha,
                COALESCE(SUM(i.monto), 0) AS monto
           FROM tesoreria_cobros c
           JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
           JOIN tesoreria_cajas cu ON cu.id = c.cuenta_destino_id
          WHERE c.tenant_id = $1
            AND c.estado = 'pagado'
            AND c.medio_pago <> 'efectivo'
            AND COALESCE(c.fecha_pago, c.fecha) >= $2
            AND ($4::timestamptz IS NULL OR COALESCE(c.fecha_pago, c.fecha) < $4)
            AND ${cobroDelLocal('$3')}
          GROUP BY c.id, c.medio_pago, COALESCE(c.fecha_pago, c.fecha)
          ORDER BY COALESCE(c.fecha_pago, c.fecha) ASC`,
        [tenantId, desde, sucursal, corteLocal],
      );

      return {
        entradas: Number(movimientos.entradas ?? 0),
        salidas: Number(movimientos.salidas ?? 0),
        entradasEfectivo: Number(movimientos.entradas_efectivo ?? 0),
        salidasEfectivo: Number(movimientos.salidas_efectivo ?? 0),
        otrosMedios: Number(movimientos.otros_medios ?? 0),
        deltaTotal: Number(movimientos.delta_total ?? 0),
        ventasDelDia: Number(ventas?.total ?? 0),
        porMedio: cobros.map((c) => ({
          medio: c.medio_pago as CobradoPorMedio['medio'],
          monto: Number(c.monto ?? 0),
          cantidadDeCobros: Number(c.cantidad ?? 0),
        })),
        detalle: detalle.map((d) => ({
          cobroId: d.id,
          medio: d.medio_pago as CobroDelTurno['medio'],
          fecha: new Date(d.fecha).toISOString(),
          monto: Number(d.monto ?? 0),
        })),
      };
    });
  }
}
