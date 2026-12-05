import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PrecioCliente } from '../../../domain/entities/precio-cliente.entity';
import { PrecioClienteRepository } from '../../../domain/repositories/precio-cliente.repository';
import { PrecioClienteOrmEntity } from './precio-cliente.orm-entity';
import { precioClienteAOrm, precioClienteDesdeOrm } from './catalogo-orm.mapper';

@Injectable()
export class TypeOrmPrecioClienteRepository implements PrecioClienteRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(precioCliente: PrecioCliente): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(PrecioClienteOrmEntity, precioClienteAOrm(precioCliente, tenantId));
      await encolarEnOutbox(manager, tenantId, precioCliente.id.toString(), precioCliente.domainEvents);
    });
  }

  async precioPara(
    productoId: UniqueEntityId,
    clienteId: UniqueEntityId,
  ): Promise<PrecioCliente | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(PrecioClienteOrmEntity, {
      where: {
        productoId: productoId.toString(),
        clienteId: clienteId.toString(),
        tenantId,
      },
    });
    return fila ? precioClienteDesdeOrm(fila) : null;
  }

  async eliminarPara(productoId: UniqueEntityId, clienteId: UniqueEntityId): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.manager.delete(PrecioClienteOrmEntity, {
      productoId: productoId.toString(),
      clienteId: clienteId.toString(),
      tenantId,
    });
  }

  async listarDeCliente(clienteId: UniqueEntityId): Promise<PrecioCliente[]> {
    const filas = await this.dataSource.manager.find(PrecioClienteOrmEntity, {
      where: {
        clienteId: clienteId.toString(),
        tenantId: TenantContext.currentTenantId(),
      },
    });
    return filas.map(precioClienteDesdeOrm);
  }
}
