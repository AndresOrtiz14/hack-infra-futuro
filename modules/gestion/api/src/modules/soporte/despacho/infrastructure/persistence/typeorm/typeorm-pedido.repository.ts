import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { Pedido, type EstadoPedido } from '../../../domain/entities/pedido.entity';
import { PedidoRepository } from '../../../domain/repositories/pedido.repository';
import { PedidoOrmEntity } from './pedido.orm-entity';
import { guardarItemsDePedido, cargarItemsDePedido } from './remito-items.store';

/** Adapter TypeORM de `PedidoRepository`. */
@Injectable()
export class TypeOrmPedidoRepository implements PedidoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(pedido: Pedido): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      // El local que ya tenía si existe, o el activo si es nuevo: un pedido no
      // cambia de local porque lo miren desde otro.
      const existente = await manager.findOne(PedidoOrmEntity, {
        where: { id: pedido.id.toString(), tenantId },
        select: { id: true, sucursalId: true },
      });
      const fila = new PedidoOrmEntity();
      fila.id = pedido.id.toString();
      fila.tenantId = tenantId;
      fila.sucursalId =
        existente?.sucursalId ?? SucursalContext.paraEscribir('tomar el pedido');
      fila.clienteId = pedido.clienteId.toString();
      // `date` en Postgres: se guarda el día, sin hora ni zona. Un pedido se
      // entrega un día, no a una hora.
      fila.fechaEntrega = pedido.fechaEntrega.toISOString().slice(0, 10);
      fila.estado = pedido.estado;
      fila.notas = pedido.notas;
      fila.documentoId = pedido.documentoId?.toString() ?? null;
      fila.direccionEntrega = pedido.direccionEntrega;
      fila.telefonoContacto = pedido.telefonoContacto;
      fila.repartidorId = pedido.repartidorId?.toString() ?? null;
      await manager.save(PedidoOrmEntity, fila);
      await guardarItemsDePedido(manager, fila.id, pedido.items);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Pedido | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(PedidoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (fila === null) {
      return null;
    }
    return this.rehidratar(fila, await cargarItemsDePedido(this.dataSource.manager, fila.id));
  }

  async listarPendientes(): Promise<Pedido[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(PedidoOrmEntity, {
      where: {
        tenantId,
        ...(local !== null ? { sucursalId: local } : {}),
      },
      order: { fechaEntrega: 'ASC' },
    });
    // Se filtra en memoria y no en SQL porque son dos estados de una lista
    // cerrada y corta; un `IN` acá no compra nada y sí una consulta más difícil
    // de leer.
    // `en_camino` también está pendiente: el pedido salió pero la plata todavía
    // no volvió, y el que atiende el teléfono necesita verlo.
    const pendientes = filas.filter(
      (f) => f.estado === 'pendiente' || f.estado === 'preparado' || f.estado === 'en_camino',
    );
    return Promise.all(
      pendientes.map(async (fila) =>
        this.rehidratar(fila, await cargarItemsDePedido(this.dataSource.manager, fila.id)),
      ),
    );
  }

  private rehidratar(
    fila: PedidoOrmEntity,
    items: Awaited<ReturnType<typeof cargarItemsDePedido>>,
  ): Pedido {
    return Pedido.desdePersistencia(
      {
        clienteId: UniqueEntityId.desde(fila.clienteId),
        fechaEntrega: new Date(`${fila.fechaEntrega}T12:00:00`),
        estado: fila.estado as EstadoPedido,
        items,
        notas: fila.notas,
        documentoId: fila.documentoId === null ? null : UniqueEntityId.desde(fila.documentoId),
        direccionEntrega: fila.direccionEntrega ?? null,
        telefonoContacto: fila.telefonoContacto ?? null,
        repartidorId: fila.repartidorId === null ? null : UniqueEntityId.desde(fila.repartidorId),
      },
      UniqueEntityId.desde(fila.id),
    );
  }
}
