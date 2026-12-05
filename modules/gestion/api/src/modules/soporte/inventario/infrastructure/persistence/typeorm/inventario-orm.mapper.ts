import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../../../domain/entities/stock-producto.entity';
import { MovimientoStock } from '../../../domain/entities/movimiento-stock.entity';
import { TipoMovimiento } from '../../../domain/value-objects/tipo-movimiento.vo';
import { MotivoMovimiento } from '../../../domain/value-objects/motivo-movimiento.vo';
import { StockProductoOrmEntity } from './stock-producto.orm-entity';
import { MovimientoStockOrmEntity } from './movimiento-stock.orm-entity';

export function stockProductoAOrm(
  stock: StockProducto,
  tenantId: string,
  sucursalId: string,
): StockProductoOrmEntity {
  const fila = new StockProductoOrmEntity();
  fila.id = stock.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  fila.productoId = stock.productoId.toString();
  fila.saldoActual = String(stock.cantidad);
  fila.stockMinimo = String(stock.stockMinimo);
  return fila;
}

export function stockProductoDesdeOrm(fila: StockProductoOrmEntity): StockProducto {
  return StockProducto.desdePersistencia(
    {
      productoId: UniqueEntityId.desde(fila.productoId),
      cantidad: Number(fila.saldoActual),
      stockMinimo: Number(fila.stockMinimo),
    },
    UniqueEntityId.desde(fila.id),
  );
}

export function movimientoStockAOrm(
  movimiento: MovimientoStock,
  tenantId: string,
  stockProductoId: string | null,
  sucursalId: string,
): MovimientoStockOrmEntity {
  const fila = new MovimientoStockOrmEntity();
  fila.id = movimiento.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  fila.productoId = movimiento.productoId.toString();
  fila.stockProductoId = stockProductoId;
  fila.tipo = movimiento.tipo.codigo;
  fila.cantidad = String(movimiento.cantidad);
  fila.motivo = movimiento.motivo.codigo;
  fila.cantidadResultante = String(movimiento.cantidadResultante);
  fila.fecha = movimiento.occurredOn;
  fila.referenciaId = movimiento.referenciaId;
  return fila;
}

export function movimientoStockDesdeOrm(fila: MovimientoStockOrmEntity): MovimientoStock {
  return MovimientoStock.desdePersistencia(
    {
      productoId: UniqueEntityId.desde(fila.productoId),
      tipo: TipoMovimiento.desdeCodigo(fila.tipo),
      cantidad: Number(fila.cantidad),
      motivo: MotivoMovimiento.desdeCodigo(fila.motivo),
      cantidadResultante: Number(fila.cantidadResultante),
      occurredOn: fila.fecha,
      referenciaId: fila.referenciaId,
    },
    UniqueEntityId.desde(fila.id),
  );
}
