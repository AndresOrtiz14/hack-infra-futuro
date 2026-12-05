import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

export interface EnvasesDeCliente {
  clienteId: string;
  nombre: string;
  /** Cuántos se le dejaron en total. */
  dejados: number;
  /** Cuántos devolvió. */
  recuperados: number;
  /** Los que todavía tiene. Negativo = devolvió más de los que se le dejaron. */
  enSuPoder: number;
}

/**
 * CUÁNTOS CAJONES HAY EN LA CALLE Y EN PODER DE QUIÉN.
 *
 * El envase retornable que ya existía es de mostrador: se cobra y se devuelve
 * ahí mismo. En la distribuidora el envase VIAJA, y el saldo de cada cliente se
 * lleva en una libreta que nadie cuadra: todos los años se pierden unos cuantos
 * y nadie sabe dónde quedaron.
 *
 * Cuenta TODO el historial y no un período: un cajón que se dejó en marzo sigue
 * afuera en agosto, y acotarlo a un mes daría un número que no significa nada.
 */
@Injectable()
export class EnvasesEnLaCalleQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async porCliente(): Promise<EnvasesDeCliente[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId];
    if (local !== null) params.push(local);

    return this.dataSource.query(
      `SELECT p.cliente_id AS "clienteId",
              COALESCE(c.nombre, 'Cliente dado de baja') AS nombre,
              sum(par.envases_dejados)::int AS dejados,
              sum(par.envases_recuperados)::int AS recuperados,
              (sum(par.envases_dejados) - sum(par.envases_recuperados))::int AS "enSuPoder"
         FROM despacho_rutas_paradas par
         JOIN despacho_rutas r ON r.id = par.ruta_id
         JOIN despacho_pedidos p ON p.id = par.pedido_id
         LEFT JOIN clientes_clientes c ON c.id = p.cliente_id
        WHERE r.tenant_id = $1
          ${local !== null ? 'AND r.sucursal_id = $2' : ''}
        GROUP BY p.cliente_id, c.nombre
       HAVING sum(par.envases_dejados) <> 0 OR sum(par.envases_recuperados) <> 0
        ORDER BY "enSuPoder" DESC`,
      params,
    );
  }
}
