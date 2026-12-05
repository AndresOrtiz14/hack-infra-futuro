import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

export interface FiadoPorCostumbre {
  usuarioId: string;
  nombre: string;
  otorgadoEl: string;
}

/**
 * Cuántos días se le cuenta al dueño que se le dio Fiado a alguien.
 *
 * Es un aviso de despliegue y no una bandeja: pasado un mes, el que no lo quiso
 * sacar ya lo decidió, y un cartel que no se va deja de leerse.
 */
export const DIAS_DEL_AVISO_DE_FIADO = 30;

/**
 * A QUIÉN SE LE DIO FIADO PORQUE YA FIABA (ver la migración
 * `ElQueYaFiabaSigueFiando`).
 *
 * El permiso lo maneja el dueño, así que el dueño tiene que enterarse de que
 * alguien lo tiene sin que él lo haya marcado. Devuelve solo a los que todavía
 * lo tienen y siguen activos: si el dueño ya se lo sacó, el aviso no tiene nada
 * más que contar.
 *
 * Es de lectura y de infraestructura, como `NombresDeUsuariosQuery`: no
 * rehidrata el agregado, porque el dato es de la migración y no del usuario.
 */
@Injectable()
export class FiadoPorCostumbreQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async recientes(): Promise<FiadoPorCostumbre[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ usuario_id: string; nombre: string; otorgado_el: Date }> = await this.dataSource.query(
      `SELECT f.usuario_id, COALESCE(NULLIF(u.nombre, ''), u.username) AS nombre, f.otorgado_el
         FROM identidad_fiado_por_costumbre f
         JOIN identidad_usuarios u ON u.id = f.usuario_id AND u.tenant_id = f.tenant_id
        WHERE f.tenant_id = $1
          AND u.activo = true
          AND u.es_admin = false
          AND u.modulos_permitidos @> '["cuenta_corriente"]'::jsonb
          AND f.otorgado_el > now() - make_interval(days => $2)
        ORDER BY nombre`,
      [tenantId, DIAS_DEL_AVISO_DE_FIADO],
    );
    return filas.map((f) => ({
      usuarioId: f.usuario_id,
      nombre: f.nombre,
      otorgadoEl: new Date(f.otorgado_el).toISOString(),
    }));
  }
}
