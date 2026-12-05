import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SaldoPendienteVentaPort } from '../../../application/ports/saldo-pendiente-venta.port';
import { CobradoPorVentaPort } from '../../../application/ports/cobrado-por-venta.port';
import { PREFIJO_COBRADA_EN_SU_DIA } from '../../../application/ports/ventas-sin-cobro.port';

/**
 * Cuánto queda por cobrar de cada venta, calculado con datos PROPIOS de
 * tesorería.
 *
 * POR QUÉ NO PREGUNTARLE A VENTAS: no hace falta. Al emitirse, toda venta deja
 * un cargo en la cuenta corriente del cliente con `referencia_id` = el id de la
 * venta y el total del documento — o sea que tesorería ya sabe cuánto vale cada
 * venta, sin cruzar módulos ni abrir un ciclo entre `VentasModule` y
 * `TesoreriaModule`.
 *
 * Pendiente = lo que la venta cargó − lo que ya se le imputó en cobros pagados
 * − lo que un administrador dejó como cobrado en su día (29-11-2026).
 */
@Injectable()
export class SaldoPendienteVentaQuery implements SaldoPendienteVentaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async pendientePorVenta(ventaIds: string[]): Promise<Map<string, number>> {
    return pendientePorVentaConManager(this.dataSource.manager, TenantContext.currentTenantId(), ventaIds);
  }
}

/**
 * Cuánto se le imputó ya a cada venta, en cobros PAGADOS.
 *
 * Las imputaciones las escribe el registro del cobro en su misma transacción,
 * así que este número está disponible en el acto — a diferencia del cargo en
 * cuenta corriente, que una boleta de mostrador al consumidor final ni
 * siquiera deja. Es lo que el salón compara contra el total del documento para
 * reconocer un cobro cortado a la mitad.
 */
@Injectable()
export class CobradoPorVentaQuery implements CobradoPorVentaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async cobradoPorVenta(ventaIds: string[]): Promise<Map<string, number>> {
    if (ventaIds.length === 0) {
      return new Map();
    }
    const filas: Array<{ venta_id: string; imputado: string }> = await this.dataSource.manager.query(
      `SELECT i.venta_id, SUM(i.monto) AS imputado
         FROM tesoreria_imputaciones_cobro i
         JOIN tesoreria_cobros c ON c.id = i.cobro_id
        WHERE c.tenant_id = $1
          AND c.estado = 'pagado'
          AND i.venta_id = ANY($2::uuid[])
        GROUP BY i.venta_id`,
      [TenantContext.currentTenantId(), ventaIds],
    );
    return new Map(filas.map((fila) => [fila.venta_id, Number(fila.imputado)]));
  }
}

/**
 * El mismo cálculo, pero con el manager que pase el caller.
 *
 * Existe porque este número se necesita en DOS momentos con garantías
 * distintas: como foto rápida para responderle al que llama (la clase de
 * arriba, fuera de toda transacción), y como AUTORIDAD dentro de la sección
 * crítica que escribe las imputaciones (`validarImputacionesBajoCandado`),
 * donde tiene que leerse con los candados ya tomados o dos cobros paralelos
 * ven la misma foto vieja y los dos pasan.
 */
export async function pendientePorVentaConManager(
  manager: Pick<EntityManager, 'query'>,
  tenantId: string,
  ventaIds: string[],
): Promise<Map<string, number>> {
  if (ventaIds.length === 0) {
    return new Map();
  }

  const filas: Array<{ venta_id: string; cargado: string; imputado: string; en_su_dia: string }> = await manager.query(
    `SELECT v.venta_id,
            COALESCE(cargos.cargado, 0)     AS cargado,
            COALESCE(imputa.imputado, 0)    AS imputado,
            COALESCE(saldada.monto, 0)      AS en_su_dia
       FROM unnest($2::uuid[]) AS v(venta_id)
       LEFT JOIN (
         SELECT m.referencia_id::uuid AS venta_id, SUM(m.monto) AS cargado
           FROM tesoreria_movimientos_cta_cte m
          WHERE m.tenant_id = $1
            -- La nota de débito también se cobra contra ella misma (24-10-2026).
            AND m.origen IN ('venta', 'nd')
            AND m.tipo = 'cargo'
            AND m.referencia_id = ANY($2::text[])
          GROUP BY m.referencia_id
       ) cargos ON cargos.venta_id = v.venta_id
       LEFT JOIN (
         -- Solo cobros PAGADOS: uno anulado no reserva nada.
         SELECT i.venta_id, SUM(i.monto) AS imputado
           FROM tesoreria_imputaciones_cobro i
           JOIN tesoreria_cobros c ON c.id = i.cobro_id
          WHERE c.tenant_id = $1
            AND c.estado = 'pagado'
            AND i.venta_id = ANY($2::uuid[])
          GROUP BY i.venta_id
       ) imputa ON imputa.venta_id = v.venta_id
       LEFT JOIN (
         -- La venta de un turno cerrado que un administrador dejó como cobrada
         -- en su día: su plata ya entró, no se vuelve a cobrar (29-11-2026).
         SELECT m.referencia_id, SUM(m.monto) AS monto
           FROM tesoreria_movimientos_cta_cte m
          WHERE m.tenant_id = $1
            AND m.tipo = 'abono'
            AND m.referencia_id = ANY($3::text[])
          GROUP BY m.referencia_id
       ) saldada ON saldada.referencia_id = $4::text || v.venta_id::text`,
    [tenantId, ventaIds, ventaIds.map((id) => `${PREFIJO_COBRADA_EN_SU_DIA}${id}`), PREFIJO_COBRADA_EN_SU_DIA],
  );

  const pendiente = new Map<string, number>();
  for (const fila of filas) {
    const cargado = Number(fila.cargado);
    // Sin cargo registrado no se puede afirmar nada de esa venta: se deja
    // fuera del mapa a propósito, y el caso de uso la acepta en vez de
    // frenar un cobro con la plata ya en el mostrador.
    if (cargado === 0) {
      continue;
    }
    pendiente.set(fila.venta_id, cargado - Number(fila.imputado) - Number(fila.en_su_dia));
  }
  return pendiente;
}
