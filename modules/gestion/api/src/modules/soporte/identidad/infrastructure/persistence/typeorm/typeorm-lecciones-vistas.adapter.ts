import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { LeccionesVistasPort } from '../../../application/ports/lecciones-vistas.port';

/** Cumple `LeccionesVistasPort` con `identidad_lecciones_vistas`, del negocio de la sesión. */
@Injectable()
export class TypeOrmLeccionesVistasAdapter extends LeccionesVistasPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async deLaPersona(usuarioId: string): Promise<string[]> {
    const filas: Array<{ parte: string }> = await this.dataSource.query(
      `SELECT parte FROM identidad_lecciones_vistas WHERE tenant_id = $1 AND usuario_id = $2 ORDER BY vista_el`,
      [TenantContext.currentTenantId(), usuarioId],
    );
    return filas.map((f) => f.parte);
  }

  async anotar(usuarioId: string, parte: string): Promise<string[]> {
    await this.dataSource.query(
      `INSERT INTO identidad_lecciones_vistas (usuario_id, tenant_id, parte) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [usuarioId, TenantContext.currentTenantId(), parte],
    );
    return this.deLaPersona(usuarioId);
  }
}
