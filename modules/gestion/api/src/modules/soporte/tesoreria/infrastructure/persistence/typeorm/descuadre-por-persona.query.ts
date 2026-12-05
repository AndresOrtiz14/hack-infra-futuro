import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

/** Un medio no efectivo, acumulado: cuántos cierres lo declararon y cómo les fue. */
export interface DescuadreDeMedioCrudo {
  cierres: number;
  descuadreTotal: number;
  peorFaltante: number;
}

/** La fila cruda: el nombre lo pone el adapter, acá solo sale el id. */
export interface DescuadreCrudo {
  usuarioId: string;
  cierres: number;
  cuadraron: number;
  /** Solo efectivo, como siempre. */
  descuadreTotal: number;
  peorFaltante: number;
  /** C2: tarjeta y transferencia por separado (C2-RF6). */
  tarjeta: DescuadreDeMedioCrudo;
  transferencia: DescuadreDeMedioCrudo;
}

/**
 * El descuadre acumulado por quien CERRÓ, de los últimos N días.
 *
 * El descuadre de EFECTIVO no está guardado como columna: se deriva del resumen
 * congelado, `saldo_final − (saldo_inicial + cobros − egresos)`. Se calcula
 * acá en SQL y no en memoria porque la respuesta son cinco filas, no
 * doscientos cierres.
 *
 * C2: la tarjeta y la transferencia salen de las `lineas` (jsonb) del cierre,
 * POR SEPARADO del efectivo. Un faltante de tarjeta casi siempre es una venta
 * digitada dos veces en la máquina, no plata que falta del cajón; sumarlos
 * en un solo número acusaría a la persona equivocada. Los cierres viejos no
 * tienen líneas y no aportan a esas columnas (C2-RN1). Una línea sin
 * declarar (`declarado` null) tampoco: sin declaración no hay veredicto.
 *
 * Los cierres sin `usuario_cierre_id` quedan fuera a propósito: son los
 * anteriores a que se guardara quién cerraba, y meterlos como "sin nombre"
 * inventaría una persona que no existe.
 *
 * SOLO LOS CIERRES DEL LOCAL DE LA SESIÓN (24-10-2026). Antes salían los de
 * todos los locales: el cajero del Centro leía cómo venían cuadrando los del
 * Norte. "Todos los locales" (el administrador) los sigue viendo todos. Un
 * cierre sin local (los de antes) es del local de su caja.
 */
@Injectable()
export class DescuadrePorPersonaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async porUsuario(dias: number): Promise<DescuadreCrudo[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const filas: Array<Record<string, string>> = await this.dataSource.query(
      `WITH cerrados AS (
         SELECT id,
                usuario_cierre_id,
                resumen_saldo_final - (resumen_saldo_inicial + resumen_cobros - resumen_egresos) AS descuadre,
                lineas
           FROM tesoreria_cierres_caja cc
          WHERE tenant_id = $1
            AND ($3::uuid IS NULL OR cc.sucursal_id = $3::uuid OR (cc.sucursal_id IS NULL AND EXISTS (
                  SELECT 1 FROM tesoreria_cajas k
                   WHERE k.id = cc.cuenta_id AND k.tenant_id = cc.tenant_id AND k.sucursal_id = $3::uuid)))
            AND estado = 'cerrado'
            AND usuario_cierre_id IS NOT NULL
            AND resumen_saldo_final IS NOT NULL
            AND COALESCE(cerrado_en, fecha) >= now() - ($2 || ' days')::interval
       ),
       -- Una fila por (cierre, medio) declarado, solo los medios que no son efectivo.
       por_medio AS (
         SELECT c.usuario_cierre_id,
                l->>'medio' AS medio,
                (l->>'declarado')::bigint - (l->>'esperado')::bigint AS descuadre
           FROM cerrados c
           CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.lineas, '[]'::jsonb)) AS l
          WHERE l->>'medio' IN ('tarjeta', 'transferencia')
            AND l->>'declarado' IS NOT NULL
            AND jsonb_typeof(l->'declarado') = 'number'
       ),
       medios AS (
         SELECT usuario_cierre_id,
                count(*) FILTER (WHERE medio = 'tarjeta')::int AS tarjeta_cierres,
                COALESCE(SUM(descuadre) FILTER (WHERE medio = 'tarjeta'), 0)::bigint AS tarjeta_total,
                COALESCE(-MIN(descuadre) FILTER (WHERE medio = 'tarjeta' AND descuadre < 0), 0)::bigint AS tarjeta_peor,
                count(*) FILTER (WHERE medio = 'transferencia')::int AS transferencia_cierres,
                COALESCE(SUM(descuadre) FILTER (WHERE medio = 'transferencia'), 0)::bigint AS transferencia_total,
                COALESCE(-MIN(descuadre) FILTER (WHERE medio = 'transferencia' AND descuadre < 0), 0)::bigint AS transferencia_peor
           FROM por_medio
          GROUP BY usuario_cierre_id
       )
       SELECT c.usuario_cierre_id AS usuario_id,
              count(*)::int AS cierres,
              count(*) FILTER (WHERE c.descuadre = 0)::int AS cuadraron,
              COALESCE(SUM(c.descuadre), 0)::bigint AS descuadre_total,
              COALESCE(-MIN(c.descuadre) FILTER (WHERE c.descuadre < 0), 0)::bigint AS peor_faltante,
              COALESCE(MAX(m.tarjeta_cierres), 0)::int AS tarjeta_cierres,
              COALESCE(MAX(m.tarjeta_total), 0)::bigint AS tarjeta_total,
              COALESCE(MAX(m.tarjeta_peor), 0)::bigint AS tarjeta_peor,
              COALESCE(MAX(m.transferencia_cierres), 0)::int AS transferencia_cierres,
              COALESCE(MAX(m.transferencia_total), 0)::bigint AS transferencia_total,
              COALESCE(MAX(m.transferencia_peor), 0)::bigint AS transferencia_peor
         FROM cerrados c
         LEFT JOIN medios m ON m.usuario_cierre_id = c.usuario_cierre_id
        GROUP BY c.usuario_cierre_id
        -- El que más faltante de efectivo acumula, primero: es a quien hay que mirar.
        ORDER BY SUM(c.descuadre) ASC`,
      [tenantId, String(dias), local],
    );
    return filas.map((f) => ({
      usuarioId: f.usuario_id,
      cierres: Number(f.cierres),
      cuadraron: Number(f.cuadraron),
      descuadreTotal: Number(f.descuadre_total),
      peorFaltante: Number(f.peor_faltante),
      tarjeta: {
        cierres: Number(f.tarjeta_cierres),
        descuadreTotal: Number(f.tarjeta_total),
        peorFaltante: Number(f.tarjeta_peor),
      },
      transferencia: {
        cierres: Number(f.transferencia_cierres),
        descuadreTotal: Number(f.transferencia_total),
        peorFaltante: Number(f.transferencia_peor),
      },
    }));
  }
}
