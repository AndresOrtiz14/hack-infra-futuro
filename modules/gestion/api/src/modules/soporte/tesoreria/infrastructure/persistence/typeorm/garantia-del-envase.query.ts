import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { GarantiaDelEnvase, GarantiaDelEnvasePort } from '../../../application/ports/garantia-del-envase.port';

/**
 * El depósito del envase de un producto, leído del catálogo (#31). Es una
 * lectura de un dato, no un repositorio: tesorería no importa el módulo de
 * catálogo para esto, y filtra por negocio como todo lo demás.
 */
@Injectable()
export class GarantiaDelEnvaseQuery implements GarantiaDelEnvasePort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async de(productoId: string): Promise<GarantiaDelEnvase | null> {
    // Un id que no es uuid no es de ningún producto: sin esto la base reclama.
    if (!/^[0-9a-f-]{36}$/i.test(productoId)) return null;
    const [fila]: Array<{ nombre: string; deposito_envase: number | null }> = await this.dataSource.query(
      `SELECT nombre, deposito_envase
         FROM catalogo_productos
        WHERE tenant_id = $1 AND id = $2::uuid`,
      [TenantContext.currentTenantId(), productoId],
    );
    if (fila === undefined || fila.deposito_envase === null || Number(fila.deposito_envase) <= 0) return null;
    return { nombre: fila.nombre, deposito: Number(fila.deposito_envase) };
  }
}
