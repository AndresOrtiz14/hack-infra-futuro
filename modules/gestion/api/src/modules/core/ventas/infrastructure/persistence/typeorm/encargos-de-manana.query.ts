import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EncargosDeMananaPort, EncargosDeUnLocal } from '../../../application/ports/encargos-de-manana.port';

/**
 * Los encargos abiertos (pendientes o listos) que se retiran un día, de TODOS
 * los negocios, con el nombre del cliente y del local. Cross-tenant: la corre el
 * cron antes de abrir el alcance de cada negocio.
 */
@Injectable()
export class EncargosDeMananaQuery implements EncargosDeMananaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async delDia(dia: string): Promise<EncargosDeUnLocal[]> {
    const filas: Array<{
      tenant_id: string;
      sucursal_id: string;
      local: string | null;
      cliente: string | null;
      items: Array<{ descripcion: string; cantidad: number }> | null;
    }> = await this.dataSource.query(
      `SELECT e.tenant_id, e.sucursal_id, s.nombre AS local, c.nombre AS cliente, e.items
         FROM ventas_encargos e
         LEFT JOIN tenancy_sucursales s ON s.id = e.sucursal_id
         LEFT JOIN clientes_clientes c ON c.id = e.cliente_id
        WHERE e.fecha_retiro = $1::date
          AND e.estado IN ('pendiente', 'listo')
        ORDER BY e.tenant_id, e.sucursal_id, c.nombre`,
      [dia],
    );
    const grupos = new Map<string, EncargosDeUnLocal>();
    for (const f of filas) {
      const clave = `${f.tenant_id}:${f.sucursal_id}`;
      const grupo = grupos.get(clave) ?? {
        tenantId: f.tenant_id,
        sucursalId: f.sucursal_id,
        local: f.local ?? 'el local',
        encargos: [],
      };
      grupo.encargos.push({
        cliente: f.cliente?.trim() || 'Sin nombre',
        que: (f.items ?? []).map((i) => `${i.cantidad} ${i.descripcion}`).join(' · '),
      });
      grupos.set(clave, grupo);
    }
    return [...grupos.values()];
  }
}
