import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `MovimientoStock` (kardex, append-only). Se identifica
 * principalmente por `producto_id` (mismo campo que expone el dominio y que
 * usa `MovimientoStockRepository.listarPorProducto`); `stock_producto_id` es
 * un dato de lineage adicional (el id del agregado `StockProducto` dueño),
 * poblado best-effort por el repositorio — ver `typeorm-movimiento-stock.repository.ts`.
 *
 * `referencia_id` es opcional (null en movimientos manuales vía HTTP) y es la
 * base de la idempotencia de los handlers de eventos (compra/venta/remito):
 * `MovimientoStockRepository.existeConReferencia` la consulta antes de
 * aplicar un movimiento originado por un evento, para no duplicar stock si el
 * bus reentrega el mismo evento (camino rápido + outbox).
 *
 * Ese chequeo es leer-y-después-escribir, así que el índice de
 * `(tenant_id, referencia_id)` es ÚNICO y PARCIAL (migración `1784540000000`):
 * es lo que hace que la regla sea verdad y no un acuerdo entre procesos, ahora
 * que el poller del outbox y el request escriben en paralelo. Parcial porque
 * los movimientos manuales no tienen referencia y no deben competir entre sí.
 * Acá el único cierra el agujero de verdad porque `TypeOrmStockRepository`
 * guarda saldo y movimientos en la MISMA transacción: al rechazar el duplicado
 * se revierte también el saldo.
 */
@Entity({ name: 'inventario_movimientos' })
@Index(['tenantId'])
@Index(['productoId'])
@Index(['tenantId', 'referenciaId'], { unique: true, where: '"referencia_id" IS NOT NULL' })
export class MovimientoStockOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  /** De qué local salió o entró la mercadería. */
  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'stock_producto_id', type: 'uuid', nullable: true })
  stockProductoId!: string | null;

  @Column({ type: 'varchar', length: 10 })
  tipo!: string;

  @Column({ type: 'numeric', precision: 14, scale: 3 })
  cantidad!: string;

  @Column({ type: 'varchar', length: 20 })
  motivo!: string;

  @Column({ name: 'cantidad_resultante', type: 'numeric', precision: 14, scale: 3 })
  cantidadResultante!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  @Column({ name: 'referencia_id', type: 'varchar', length: 200, nullable: true })
  referenciaId!: string | null;
}
