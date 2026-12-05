import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { MovimientoEnvaseProveedor } from '../../../domain/entities/movimiento-envase-proveedor.entity';
import {
  EnvasesEnPoderMio,
  MovimientoEnvaseProveedorRepository,
} from '../../../domain/repositories/movimiento-envase-proveedor.repository';
import { MovimientoEnvaseProveedorTypeormEntity } from './movimiento-envase-proveedor.orm-entity';

@Injectable()
export class MovimientoEnvaseProveedorTypeormRepository
  implements MovimientoEnvaseProveedorRepository
{
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(movimiento: MovimientoEnvaseProveedor): Promise<void> {
    const fila = new MovimientoEnvaseProveedorTypeormEntity();
    fila.id = movimiento.id.toString();
    fila.tenantId = TenantContext.currentTenantId();
    fila.proveedorId = movimiento.proveedorId.toString();
    fila.fecha = movimiento.fecha;
    fila.recibidos = movimiento.recibidos;
    fila.devueltos = movimiento.devueltos;
    fila.nota = movimiento.nota;
    await this.dataSource.manager.save(MovimientoEnvaseProveedorTypeormEntity, fila);
  }

  /**
   * NO filtra por local ni por fecha: un cajón dejado en marzo sigue afuera en
   * agosto, y el puesto de la feria reclama por el total, no por sucursal.
   */
  async saldos(): Promise<EnvasesEnPoderMio[]> {
    const filas: Array<{
      proveedorId: string;
      proveedor: string;
      recibidos: string;
      devueltos: string;
    }> = await this.dataSource.query(
      `SELECT e.proveedor_id AS "proveedorId",
              p.nombre AS proveedor,
              sum(e.recibidos) AS recibidos,
              sum(e.devueltos) AS devueltos
         FROM compras_envases_proveedor e
         JOIN compras_proveedores p ON p.id = e.proveedor_id
        WHERE e.tenant_id = $1::uuid
        GROUP BY e.proveedor_id, p.nombre
        ORDER BY sum(e.recibidos) - sum(e.devueltos) DESC, p.nombre`,
      [TenantContext.currentTenantId()],
    );
    return filas.map((f) => {
      const recibidos = Number(f.recibidos);
      const devueltos = Number(f.devueltos);
      return {
        proveedorId: f.proveedorId,
        proveedor: f.proveedor,
        recibidos,
        devueltos,
        // Devolver más de lo que dejó no es una deuda del proveedor conmigo:
        // es que se llevó cajones míos, y eso se arregla hablando, no con un
        // número negativo en la pantalla.
        enPoderMio: Math.max(recibidos - devueltos, 0),
      };
    });
  }
}
