import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { SesionesCerradasPort } from '../../../application/ports/sesiones-cerradas.port';

/**
 * Cumple `SesionesCerradasPort` con la tabla `identidad_sesiones_cerradas`.
 * Una sesión dura a lo más noventa días: lo cerrado hace más que eso ya no
 * puede renovarse de todos modos, y se borra al anotar una nueva.
 */
@Injectable()
export class TypeOrmSesionesCerradasAdapter extends SesionesCerradasPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async cerrar(usuarioId: string, inicio: number): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO identidad_sesiones_cerradas (usuario_id, inicio) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [usuarioId, inicio],
    );
    await this.dataSource.query(
      `DELETE FROM identidad_sesiones_cerradas WHERE cerrada_el < now() - interval '91 days'`,
    );
  }

  async estaCerrada(usuarioId: string, inicio: number): Promise<boolean> {
    const filas: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM identidad_sesiones_cerradas WHERE usuario_id = $1 AND inicio = $2`,
      [usuarioId, inicio],
    );
    return filas.length > 0;
  }
}
