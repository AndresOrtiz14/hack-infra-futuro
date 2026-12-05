import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TurnoCandidato, TurnosSinCerrarPort } from '../../../application/ports/turnos-sin-cerrar.port';

/**
 * Los turnos abiertos de TODOS los negocios cuyos locales tienen hora de
 * cierre. Cross-tenant a propósito: la corre el cron antes de abrir el scope
 * de cada tenant (misma forma que `FiscalTenantsPendientesQuery`).
 */
@Injectable()
export class TurnosSinCerrarQuery implements TurnosSinCerrarPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async candidatos(): Promise<TurnoCandidato[]> {
    const filas: Array<Record<string, string> & { abierto_el: Date | string }> = await this.dataSource.query(
      `SELECT c.tenant_id, c.id AS cierre_id, s.id AS sucursal_id, s.nombre AS local, s.hora_de_cierre, c.fecha AS abierto_el
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
         JOIN tenancy_sucursales s ON s.id = cu.sucursal_id
        WHERE c.estado = 'abierto'
          AND c.aviso_sin_cerrar_en IS NULL
          AND cu.tipo = 'caja'
          AND s.activa = true
          AND s.hora_de_cierre IS NOT NULL`,
    );
    return filas.map((f) => ({
      tenantId: f.tenant_id,
      cierreId: f.cierre_id,
      sucursalId: f.sucursal_id,
      local: f.local,
      horaDeCierre: f.hora_de_cierre,
      abiertoEl: new Date(f.abierto_el),
    }));
  }

  /**
   * El claim del aviso: un solo UPDATE condicional, sin leer antes. Con dos
   * réplicas disparando el cron a la vez, las dos llegan acá y la base deja
   * pasar UNA — `rowCount` 0 para la otra. (En `dataSource.query`, un UPDATE
   * devuelve `[filas, afectadas]`.)
   */
  async marcarAvisado(cierreId: string): Promise<boolean> {
    const [, afectadas]: [unknown[], number] = await this.dataSource.query(
      `UPDATE tesoreria_cierres_caja SET aviso_sin_cerrar_en = now()
        WHERE id = $1 AND aviso_sin_cerrar_en IS NULL`,
      [cierreId],
    );
    return afectadas === 1;
  }
}
