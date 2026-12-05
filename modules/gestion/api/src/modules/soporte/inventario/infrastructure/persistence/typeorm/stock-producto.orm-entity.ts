import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `StockProducto`. `saldoActual`/`stockMinimo` son `numeric` en
 * Postgres (admiten decimales, ej. kg) y el driver `pg` los devuelve como
 * `string`; se tipan `string` acá y el mapper (`inventario-orm.mapper.ts`)
 * hace `Number(...)` al reconstruir el dominio — mismo patrón que
 * `LineaVentaOrmEntity.cantidad` en ventas.
 *
 * A lo más una fila por (tenant, LOCAL, producto): índice único.
 */
@Entity({ name: 'inventario_stocks' })
// El MISMO producto tiene existencias distintas en cada local: la ficha es
// única por (tenant, local, producto), no por (tenant, producto).
@Index(['tenantId', 'sucursalId', 'productoId'], { unique: true })
export class StockProductoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  /** En qué local están estas existencias. Nunca null: el stock es de un local. */
  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'saldo_actual', type: 'numeric', precision: 14, scale: 3 })
  saldoActual!: string;

  @Column({ name: 'stock_minimo', type: 'numeric', precision: 14, scale: 3, default: 0 })
  stockMinimo!: string;

  /**
   * Si este producto se vende en ESTE local (24-10-2026). Apagado no aparece en
   * el mostrador ni en el conteo del local, y su saldo se conserva. Opcional
   * en el tipo a propósito: el mapper no la escribe, así que guardar la ficha
   * por un movimiento no la vuelve a prender (la cambia solo
   * `TypeOrmDondeSeVendeStore`).
   */
  @Column({ name: 'se_vende', type: 'boolean', default: true })
  seVende?: boolean;
}
