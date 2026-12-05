import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ItemRemito } from '../../../domain/entities/item-remito.entity';
import { Remito, RemitoProps } from '../../../domain/entities/remito.entity';
import { EstadoRemito } from '../../../domain/value-objects/estado-remito.vo';
import { RemitoOrmEntity } from './remito.orm-entity';
import { ItemRemitoOrmEntity } from './item-remito.orm-entity';

export function itemRemitoAOrm(item: ItemRemito, remitoId: string): ItemRemitoOrmEntity {
  const fila = new ItemRemitoOrmEntity();
  fila.id = item.id.toString();
  fila.remitoId = remitoId;
  fila.productoId = item.productoId ? item.productoId.toString() : null;
  fila.descripcion = item.descripcion;
  fila.cantidad = String(item.cantidad);
  fila.precioUnitario = item.precioUnitario !== null ? item.precioUnitario.pesos : null;
  return fila;
}

export function itemRemitoDesdeOrm(fila: ItemRemitoOrmEntity): ItemRemito {
  return ItemRemito.desdePersistencia(
    {
      productoId: fila.productoId ? UniqueEntityId.desde(fila.productoId) : null,
      descripcion: fila.descripcion,
      cantidad: Number(fila.cantidad),
      precioUnitario: fila.precioUnitario !== null ? Money.desdePesos(fila.precioUnitario) : null,
    },
    UniqueEntityId.desde(fila.id),
  );
}

/**
 * `sucursalId` explícito por la misma razón que en ventas: esta función también
 * corre al actualizar (emitir, anular) el remito, y leerlo del contexto lo
 * movería de local.
 */
export function remitoAOrm(remito: Remito, tenantId: string, sucursalId: string): RemitoOrmEntity {
  const fila = new RemitoOrmEntity();
  fila.id = remito.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  fila.clienteId = remito.clienteId.toString();
  fila.fecha = remito.fecha;
  fila.estado = remito.estado.codigo;
  fila.numero = remito.numero;
  fila.ventaId = remito.ventaId ? remito.ventaId.toString() : null;
  return fila;
}

export function remitoDesdeOrm(fila: RemitoOrmEntity, items: ItemRemito[]): Remito {
  const props: RemitoProps = {
    clienteId: UniqueEntityId.desde(fila.clienteId),
    fecha: fila.fecha,
    items,
    estado: EstadoRemito.desdeCodigo(fila.estado),
    ventaId: fila.ventaId ? UniqueEntityId.desde(fila.ventaId) : null,
    numero: fila.numero,
  };
  return Remito.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}
