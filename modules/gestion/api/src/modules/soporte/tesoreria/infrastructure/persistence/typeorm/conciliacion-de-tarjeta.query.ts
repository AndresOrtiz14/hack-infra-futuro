import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ConciliacionDeTarjetaPort } from '../../../application/ports/abonos-de-tarjeta.port';
import { CATEGORIA_COMISIONES_DE_TARJETA } from '../../../application/ports/registro-de-gastos.port';
import { finDelDiaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { aFechaLocal } from '../../../application/fecha-local';
import { cobroDelLocal } from './cobro-del-local.sql';
import { ES_DEVOLUCION_A_LA_TARJETA } from './devolucion-a-la-tarjeta.sql';

/**
 * Lo vendido con tarjeta (desde los cobros pagados, débito y crédito aparte)
 * y las comisiones registradas (los gastos de "Comisiones de tarjeta") en un
 * período. Lectura pura para el reporte de conciliación (C4-RF3). Las
 * comisiones se leen de la tabla de gastos por SQL, igual que el arqueo lee
 * las ventas: tesorería no importa el módulo de compras para un SUM.
 *
 * "Transbank por cobrar" es del negocio (sin local), así que el reporte mira
 * los cobros de todos los locales cuando no hay uno activo, y solo los del
 * local cuando lo hay (ver `DEL_LOCAL`).
 */
/**
 * LO VENDIDO QUE SE VE DESDE EL LOCAL DE LA SESIÓN (`$4`; nulo = todos).
 *
 * Un cobro entra a una cuenta del local (la máquina integrada) o a una del
 * negocio ("Transbank por cobrar", que comparten los locales). Antes la del
 * negocio se contaba entera en cada local: parado en Norte se veían también
 * las ventas con tarjeta del Centro, sin su depósito (que es del Centro), y
 * salían como atrasadas. Ahora, en una cuenta del negocio, cada cobro es del
 * local donde entró su plata (el kardex lo anota, `cobro:{id}`); los de antes
 * de que el kardex guardara el local se siguen viendo en todos, como siempre.
 */
const DEL_LOCAL = cobroDelLocal('$4');

/**
 * EL ABONO DE UN ENCARGO PAGADO CON TARJETA (24-10-2026). No es un cobro: entra
 * a la máquina como un movimiento el día que lo deja, y al retirar el cobro de
 * la venta lo vuelve a incluir y un movimiento lo saca. Contando solo cobros,
 * el día del abono la máquina mostraba un depósito sin venta y el del retiro
 * una venta de más sin depósito. Con estos movimientos, cada día dice lo que
 * pasó por la máquina: el abono el día que se pasó la tarjeta, y el retiro solo
 * el saldo. Una devolución del abono resta el día que se devolvió.
 *
 * Y LA DEVOLUCIÓN A LA TARJETA de una nota de crédito o de una venta anulada
 * (S61, 12-11-2026): resta el día que se anuló en la máquina. Antes la venta
 * seguía contada como vendida y su depósito parecía atrasado para siempre.
 *
 * Alias `m` (el movimiento) y `cu` (su cuenta); `$4` es el local (nulo = todos).
 */
const MOVIMIENTOS_DE_TARJETA_SIN_COBRO = `
         FROM tesoreria_movimientos_caja m
         JOIN tesoreria_cajas cu ON cu.id = m.cuenta_id
        WHERE m.tenant_id = $1
          AND (m.referencia_id LIKE 'encargo:%' OR (${ES_DEVOLUCION_A_LA_TARJETA}))
          AND m.medio_pago IN ('debito', 'credito')
          AND m.fecha >= $2
          AND m.fecha <= $3
          AND ($4::uuid IS NULL OR cu.sucursal_id = $4::uuid
               OR (cu.sucursal_id IS NULL AND (m.sucursal_id IS NULL OR m.sucursal_id = $4::uuid)))`;

@Injectable()
export class ConciliacionDeTarjetaQuery implements ConciliacionDeTarjetaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async vendidoConTarjeta(desde: Date, hasta: Date, filtro: { cuentaId?: string } = {}): Promise<{ debito: number; credito: number }> {
    const tenantId = TenantContext.currentTenantId();
    const sucursal = SucursalContext.filtro();
    const filas: Array<{ medio_pago: string; monto: string }> = await this.dataSource.query(
      `SELECT medio_pago, COALESCE(SUM(monto), 0) AS monto FROM (
       SELECT c.medio_pago, i.monto
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_destino_id
        WHERE c.tenant_id = $1
          AND c.estado = 'pagado'
          AND c.medio_pago IN ('debito', 'credito')
          AND COALESCE(c.fecha_pago, c.fecha) >= $2
          AND COALESCE(c.fecha_pago, c.fecha) <= $3
          AND ${DEL_LOCAL}
          AND ($5::uuid IS NULL OR c.cuenta_destino_id = $5::uuid)
       UNION ALL
       SELECT m.medio_pago, m.delta AS monto ${MOVIMIENTOS_DE_TARJETA_SIN_COBRO}
          AND ($5::uuid IS NULL OR m.cuenta_id = $5::uuid)
       ) t
        GROUP BY medio_pago`,
      // `desde`/`hasta` traen días, y acá se comparan contra instantes: se
      // leen como días chilenos, no como días de la zona del servidor.
      [tenantId, inicioDelDiaChileno(aFechaLocal(desde)), finDelDiaChileno(aFechaLocal(hasta)), sucursal, filtro.cuentaId ?? null],
    );
    const de = (m: string) => Number(filas.find((f) => f.medio_pago === m)?.monto ?? 0);
    return { debito: de('debito'), credito: de('credito') };
  }

  async vendidoConTarjetaPorDia(
    desde: Date,
    hasta: Date,
    filtro: { cuentaIds?: readonly string[] } = {},
  ): Promise<Array<{ dia: string; cuentaId: string; debito: number; credito: number }>> {
    const tenantId = TenantContext.currentTenantId();
    const sucursal = SucursalContext.filtro();
    // El mismo universo que `vendidoConTarjeta`, partido por el día CHILENO del
    // pago (un cobro de las 21:00 es del día que lo vio el cajero, no del UTC)
    // y por la cuenta a la que entró (cada máquina con sus depósitos).
    const filas: Array<{ dia: string; cuenta_id: string; medio_pago: string; monto: string }> = await this.dataSource.query(
      `SELECT dia, cuenta_id, medio_pago, COALESCE(SUM(monto), 0) AS monto FROM (
       SELECT to_char(COALESCE(c.fecha_pago, c.fecha) AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS dia,
              c.cuenta_destino_id AS cuenta_id, c.medio_pago, i.monto
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_destino_id
        WHERE c.tenant_id = $1
          AND c.estado = 'pagado'
          AND c.medio_pago IN ('debito', 'credito')
          AND COALESCE(c.fecha_pago, c.fecha) >= $2
          AND COALESCE(c.fecha_pago, c.fecha) <= $3
          AND ${DEL_LOCAL}
          AND ($5::uuid[] IS NULL OR c.cuenta_destino_id = ANY($5::uuid[]))
       UNION ALL
       SELECT to_char(m.fecha AT TIME ZONE 'America/Santiago', 'YYYY-MM-DD') AS dia,
              m.cuenta_id, m.medio_pago, m.delta AS monto ${MOVIMIENTOS_DE_TARJETA_SIN_COBRO}
          AND ($5::uuid[] IS NULL OR m.cuenta_id = ANY($5::uuid[]))
       ) t
        GROUP BY 1, 2, 3`,
      [
        tenantId,
        inicioDelDiaChileno(aFechaLocal(desde)),
        finDelDiaChileno(aFechaLocal(hasta)),
        sucursal,
        filtro.cuentaIds === undefined ? null : [...filtro.cuentaIds],
      ],
    );
    const porDia = new Map<string, { dia: string; cuentaId: string; debito: number; credito: number }>();
    for (const f of filas) {
      const clave = `${f.dia}|${f.cuenta_id}`;
      const dia = porDia.get(clave) ?? { dia: f.dia, cuentaId: String(f.cuenta_id), debito: 0, credito: 0 };
      if (f.medio_pago === 'debito') dia.debito += Number(f.monto);
      else dia.credito += Number(f.monto);
      porDia.set(clave, dia);
    }
    return [...porDia.values()];
  }

  async comisionesRegistradas(desde: Date, hasta: Date): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const [fila]: Array<{ total: string | null }> = await this.dataSource.query(
      `SELECT COALESCE(SUM(g.monto_total), 0) AS total
         FROM compras_gastos g
         JOIN compras_categorias_gasto cat ON cat.id = g.categoria_id
        WHERE g.tenant_id = $1
          AND cat.nombre = $2
          AND g.estado <> 'anulado'
          AND g.fecha >= $3::date AND g.fecha <= $4::date`,
      [tenantId, CATEGORIA_COMISIONES_DE_TARJETA, aFechaLocal(desde), aFechaLocal(hasta)],
    );
    return Number(fila?.total ?? 0);
  }
}
