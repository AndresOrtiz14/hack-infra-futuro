import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';

/**
 * Cumple `DuenoDelNegocioPort` leyendo la tabla de usuarios de identidad, como
 * `IdentidadPersonasDelLocalAdapter`: es una sola pregunta e identidad sigue
 * siendo la única que escribe esa tabla.
 */
@Injectable()
export class IdentidadDuenoDelNegocioAdapter implements DuenoDelNegocioPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async puedeTocarLoDelDueno(usuarioId: string): Promise<boolean> {
    const duenos: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM identidad_usuarios WHERE tenant_id = $1 AND es_dueno`,
      [TenantContext.currentTenantId()],
    );
    return duenos.length === 0 || duenos.some((d) => d.id.toLowerCase() === usuarioId.toLowerCase());
  }
}
