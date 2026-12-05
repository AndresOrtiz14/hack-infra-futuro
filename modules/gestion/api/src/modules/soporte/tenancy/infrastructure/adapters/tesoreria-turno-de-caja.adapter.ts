import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TurnoDeCajaDelLocalPort } from '../../application/ports/turno-de-caja-del-local.port';

/**
 * Cumple `TurnoDeCajaDelLocalPort` leyendo la tabla de cierres de tesorería.
 *
 * Lectura directa y no el caso de uso de tesorería a propósito: tesorería ya
 * importa a tenancy (siembra las cuentas del negocio nuevo), así que importarla
 * de vuelta arma un ciclo de módulos por una sola pregunta de sí o no.
 */
@Injectable()
export class TesoreriaTurnoDeCajaAdapter implements TurnoDeCajaDelLocalPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * EL LOCAL SE RESUELVE COMO EN TESORERÍA, no solo por `c.sucursal_id`.
   *
   * Los turnos anteriores a que la apertura estampara el local tienen ese campo
   * en NULL (los 28 de producción son de esos) y su local es el de SU CAJA. Con
   * la condición corta, un turno legado quedaba invisible para esta pregunta y
   * el local se cerraba igual con la plata adentro, que es justo lo que se
   * quería impedir. Es la misma condición que usa el repositorio de cierres
   * para "el turno abierto de este local".
   */
  async cajaConTurnoAbierto(sucursalId: string): Promise<string | null> {
    const filas: Array<{ nombre: string | null }> = await this.dataSource.query(
      `SELECT cu.nombre
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND c.estado = 'abierto'
          AND (c.sucursal_id = $2::uuid
               OR (c.sucursal_id IS NULL AND cu.sucursal_id = $2::uuid AND cu.tipo = 'caja'))
        LIMIT 1`,
      [TenantContext.currentTenantId(), sucursalId],
    );
    if (filas.length === 0) return null;
    return filas[0].nombre ?? 'Caja';
  }
}
