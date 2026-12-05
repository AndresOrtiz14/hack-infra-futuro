import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `ItemRemito` (renglón de la guía de despacho). Tabla propia
 * `despacho_remitos_lineas` — sin relación TypeORM hacia `despacho_remitos`
 * (el repositorio controla el ciclo de vida: se reescribe completa junto con
 * su remito dueño, en la misma transacción — ver `remito-items.store.ts`).
 */
@Entity({ name: 'despacho_remitos_lineas' })
@Index(['remitoId'])
export class ItemRemitoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  /**
   * Una línea es de un remito O de un pedido, nunca de los dos. Los dos son
   * nullable porque cuál está lleno depende de quién la creó.
   */
  @Column({ name: 'remito_id', type: 'uuid', nullable: true })
  remitoId!: string | null;

  @Column({ name: 'pedido_id', type: 'uuid', nullable: true })
  pedidoId!: string | null;

  @Column({ name: 'producto_id', type: 'uuid', nullable: true })
  productoId!: string | null;

  @Column({ type: 'text' })
  descripcion!: string;

  @Column({ type: 'numeric', precision: 14, scale: 3 })
  cantidad!: string;

  /** Nulo = renglón sin valorizar (RN-04): la guía puede salir sin precio. */
  @Column({ name: 'precio_unitario', type: 'integer', nullable: true })
  precioUnitario!: number | null;
}
