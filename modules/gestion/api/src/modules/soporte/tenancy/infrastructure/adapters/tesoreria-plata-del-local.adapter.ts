import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PlataDelLocal, PlataDelLocalPort } from '../../application/ports/plata-del-local.port';

/**
 * Cumple `PlataDelLocalPort` leyendo las cajas de tesorería, por lo mismo que
 * `TesoreriaTurnoDeCajaAdapter`: tesorería ya importa a tenancy, y volver a
 * importarla arma un ciclo por una sola suma. Solo las cajas del local (el
 * cajón): la cuenta del banco o la máquina por cobrar son del negocio.
 */
@Injectable()
export class TesoreriaPlataDelLocalAdapter implements PlataDelLocalPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async queQueda(sucursalId: string): Promise<PlataDelLocal> {
    const filas: Array<{ nombre: string; saldo: string }> = await this.dataSource.query(
      `SELECT nombre, saldo_actual AS saldo
         FROM tesoreria_cajas
        WHERE tenant_id = $1 AND sucursal_id = $2::uuid AND tipo = 'caja' AND activa = true AND saldo_actual > 0
        ORDER BY nombre`,
      [TenantContext.currentTenantId(), sucursalId],
    );
    const cajas = filas.map((f) => ({ nombre: f.nombre, saldo: Number(f.saldo) }));
    return { total: cajas.reduce((suma, c) => suma + c.saldo, 0), cajas };
  }
}
