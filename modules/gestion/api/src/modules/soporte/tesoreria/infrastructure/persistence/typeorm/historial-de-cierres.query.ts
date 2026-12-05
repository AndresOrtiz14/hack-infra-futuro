import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { FiltrosDelHistorial } from '../../../application/ports/historial-de-cierres.port';
import { CierreCajaOrmEntity } from './cierre-caja.orm-entity';

export interface RetiroDelTurno {
  fecha: string;
  monto: number;
  motivo: string;
  /**
   * Se anuló con un movimiento de reversa en el mismo turno. Sigue en la lista
   * (no se borra nada) y su monto sigue en el total, porque también sigue en
   * "salió en efectivo"; la reversa entró como efectivo y está en "entró".
   */
  anulado?: boolean;
}

/**
 * Los cierres, del más nuevo al más viejo, con filtros (C5-RF4). Lectura pura
 * para la pantalla: no rehidrata el agregado porque el historial también
 * necesita lo que el dominio no modela (quién abrió, quién cerró —
 * trazabilidad de infraestructura, como en ventas).
 *
 * "Con descuadre" se evalúa en SQL sobre el resumen plano (efectivo) y sobre
 * las líneas jsonb (cualquier medio declarado con descuadre ≠ 0).
 */
@Injectable()
export class HistorialDeCierresQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(filtros: FiltrosDelHistorial, limite: number): Promise<CierreCajaOrmEntity[]> {
    const tenantId = TenantContext.currentTenantId();
    const qb = this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .orderBy('c.fecha', 'DESC')
      .take(limite);
    this.soloDelLocal(qb);
    if (filtros.cuentaId) qb.andWhere('c.cuenta_id = :cuentaId', { cuentaId: filtros.cuentaId });
    if (filtros.desde) qb.andWhere('COALESCE(c.cerrado_en, c.fecha) >= :desde', { desde: filtros.desde });
    if (filtros.hasta) qb.andWhere('COALESCE(c.cerrado_en, c.fecha) <= :hasta', { hasta: filtros.hasta });
    if (filtros.usuarioCierreId) qb.andWhere('c.usuario_cierre_id = :usuarioCierreId', { usuarioCierreId: filtros.usuarioCierreId });
    if (filtros.incluirReemplazados === false) qb.andWhere("c.estado <> 'reemplazado'");
    if (filtros.soloConDescuadre) {
      qb.andWhere(
        `(
          (c.resumen_saldo_final IS NOT NULL
             AND c.resumen_saldo_final - (c.resumen_saldo_inicial + c.resumen_cobros - c.resumen_egresos) <> 0)
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(c.lineas, '[]'::jsonb)) AS l
             WHERE jsonb_typeof(l->'declarado') = 'number'
               AND (l->>'declarado')::bigint - (l->>'esperado')::bigint <> 0
          )
        )`,
      );
    }
    return qb.getMany();
  }

  /**
   * C5: los retiros del cajón de cada cierre, desde el kardex: las salidas
   * con referencia `retiro:` entre la apertura y el cierre (o ahora, si sigue
   * abierto). Una consulta para todos los cierres listados.
   */
  async retirosDe(cierres: CierreCajaOrmEntity[]): Promise<Map<string, RetiroDelTurno[]>> {
    const porCierre = new Map<string, RetiroDelTurno[]>();
    if (cierres.length === 0) return porCierre;
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ cierre_id: string; fecha: Date; monto: string; concepto: string; anulado: boolean }> = await this.dataSource.query(
      `SELECT c.id AS cierre_id, m.fecha, -m.delta AS monto, m.concepto,
              EXISTS (
                SELECT 1 FROM tesoreria_movimientos_caja a
                 WHERE a.tenant_id = m.tenant_id
                   AND a.referencia_id = 'anula-' || m.referencia_id
                   AND a.fecha <= COALESCE(c.cerrado_en, now())
              ) AS anulado
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_movimientos_caja m
           ON m.tenant_id = c.tenant_id
          AND m.cuenta_id = c.cuenta_id
          -- También el "Sacar plata" de la tarjeta de la cuenta (ajuste-manual:),
          -- que antes salía del cajón sin aparecer en el papel del turno.
          AND (m.referencia_id LIKE 'retiro:%' OR m.referencia_id LIKE 'ajuste-manual:%')
          AND m.delta < 0
          AND m.fecha >= c.fecha
          AND m.fecha <= COALESCE(c.cerrado_en, now())
        WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])
        ORDER BY m.fecha ASC`,
      [tenantId, cierres.map((c) => c.id)],
    );
    for (const f of filas) {
      const lista = porCierre.get(f.cierre_id) ?? [];
      lista.push({
        fecha: new Date(f.fecha).toISOString(),
        monto: Number(f.monto),
        // El motivo lo dice también, para que el papel del cierre lo muestre
        // aunque la pantalla no conozca el campo nuevo.
        motivo: `${f.concepto.replace(/^(Retiro|Sacó plata):\s*/, '')}${f.anulado ? ' (anulado)' : ''}`,
        ...(f.anulado ? { anulado: true } : {}),
      });
      porCierre.set(f.cierre_id, lista);
    }
    return porCierre;
  }

  /**
   * LA DIFERENCIA AL ABRIR de cada cierre: el ajuste que anota la pantalla
   * cuando lo contado al abrir no es lo que el sistema tenía anotado. Se graba
   * justo ANTES de la apertura (para que la foto de apertura sea la plata de
   * verdad), así que no cae en ningún turno y nadie lo veía: un retiro sin
   * anotar de la noche quedaba sin rastro.
   *
   * Se reconoce por el concepto que escriben las dos cajas, en la misma cuenta,
   * entre el cierre anterior de esa cuenta y la apertura, y a lo más diez
   * minutos antes: es un paso del mismo gesto de abrir. Suma con signo: menos
   * es que había menos plata que la anotada. 0 si no hubo.
   */
  async ajustesAlAbrirDe(cierres: CierreCajaOrmEntity[]): Promise<Map<string, number>> {
    const porCierre = new Map<string, number>();
    if (cierres.length === 0) return porCierre;
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ cierre_id: string; ajuste: string }> = await this.dataSource.query(
      `SELECT c.id AS cierre_id, COALESCE(SUM(m.delta), 0) AS ajuste
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_movimientos_caja m
           ON m.tenant_id = c.tenant_id
          AND m.cuenta_id = c.cuenta_id
          AND m.concepto LIKE 'Ajuste al abrir la caja%'
          AND m.fecha <= c.fecha
          AND m.fecha >= c.fecha - interval '10 minutes'
          AND m.fecha > COALESCE(
                (SELECT MAX(p.cerrado_en) FROM tesoreria_cierres_caja p
                  WHERE p.tenant_id = c.tenant_id AND p.cuenta_id = c.cuenta_id AND p.cerrado_en <= c.fecha),
                '-infinity'::timestamptz)
        WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])
        GROUP BY c.id`,
      [tenantId, cierres.map((c) => c.id)],
    );
    for (const f of filas) porCierre.set(f.cierre_id, Number(f.ajuste));
    return porCierre;
  }

  /**
   * Los cierres que se pueden reabrir: el último cerrado de cada caja. Ver
   * `CierreNoEsElUltimoException`.
   */
  async ultimosDeCadaCaja(): Promise<Set<string>> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT DISTINCT ON (c.cuenta_id) c.id
         FROM tesoreria_cierres_caja c
        WHERE c.tenant_id = $1 AND c.estado = 'cerrado'
        ORDER BY c.cuenta_id, COALESCE(c.cerrado_en, c.fecha) DESC`,
      [tenantId],
    );
    return new Set(filas.map((f) => f.id));
  }

  async buscar(cierreId: string): Promise<CierreCajaOrmEntity | null> {
    const tenantId = TenantContext.currentTenantId();
    const qb = this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .andWhere('c.id = :cierreId', { cierreId });
    this.soloDelLocal(qb);
    return qb.getOne();
  }

  /**
   * LOS CIERRES DEL LOCAL DONDE ESTÁ LA SESIÓN (24-10-2026). Antes el historial
   * no se filtraba: quien tenía Caja en un local veía por la API los cierres
   * del otro, con su plata y quién los hizo. Parado en un local se ven los de
   * ese local; en "Todos los locales" (solo el administrador), los de todos.
   *
   * Un cierre es del local que anotó, o, si es anterior a esa columna, del
   * local de su caja: el efectivo es siempre de un local.
   */
  private soloDelLocal(qb: SelectQueryBuilder<CierreCajaOrmEntity>): void {
    const local = SucursalContext.filtro();
    if (local === null) return;
    qb.andWhere(
      `(c.sucursal_id = :localDelCierre OR (c.sucursal_id IS NULL AND EXISTS (
         SELECT 1 FROM tesoreria_cajas k
          WHERE k.id = c.cuenta_id AND k.tenant_id = c.tenant_id AND k.sucursal_id = :localDelCierre)))`,
      { localDelCierre: local },
    );
  }

  /**
   * El nombre del local de cada cierre, para "Todos los locales": las cajas
   * suelen llamarse todas "Caja" y sin esto no se sabe de dónde es cada uno.
   * Se lee de la tabla de locales sin escribirla.
   */
  async localesDe(cierres: CierreCajaOrmEntity[]): Promise<Map<string, { id: string; nombre: string }>> {
    const porCierre = new Map<string, { id: string; nombre: string }>();
    if (cierres.length === 0) return porCierre;
    const filas: Array<{ cierre_id: string; id: string; nombre: string }> = await this.dataSource.query(
      `SELECT c.id AS cierre_id, s.id, s.nombre
         FROM tesoreria_cierres_caja c
         LEFT JOIN tesoreria_cajas k ON k.id = c.cuenta_id AND k.tenant_id = c.tenant_id
         JOIN tenancy_sucursales s ON s.id = COALESCE(c.sucursal_id, k.sucursal_id) AND s.tenant_id = c.tenant_id
        WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[])`,
      [TenantContext.currentTenantId(), cierres.map((c) => c.id)],
    );
    for (const f of filas) porCierre.set(f.cierre_id, { id: f.id, nombre: f.nombre });
    return porCierre;
  }
}
