import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PersonasDelLocalPort } from '../../application/ports/personas-del-local.port';

/**
 * Cumple `PersonasDelLocalPort` leyendo la tabla de usuarios de identidad.
 *
 * Lectura directa, como `TesoreriaTurnoDeCajaAdapter`: es una sola pregunta, y
 * el repositorio de identidad no sabe contar por local. Identidad sigue siendo
 * la única que escribe esa tabla.
 *
 * Cuenta también a quien lo tiene como uno de sus otros locales (24-10-2026):
 * cerrarlo la dejaría con un local que no opera en su lista.
 *
 * Solo cuentan las ACTIVAS: quien ya no trabaja acá no traba el cierre. Si la
 * reactivan, identidad la suelta del local cerrado al activarla.
 */
@Injectable()
export class IdentidadPersonasDelLocalAdapter implements PersonasDelLocalPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async asignadas(sucursalId: string): Promise<string[]> {
    const filas: Array<{ nombre: string }> = await this.dataSource.query(
      `SELECT COALESCE(NULLIF(trim(nombre), ''), username) AS nombre
         FROM identidad_usuarios
        WHERE tenant_id = $1 AND (sucursal_id = $2::uuid OR $2::uuid = ANY(otros_locales)) AND activo
        ORDER BY 1`,
      [TenantContext.currentTenantId(), sucursalId],
    );
    return filas.map((f) => f.nombre);
  }
}
