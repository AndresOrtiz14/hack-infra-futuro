import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('catalogo_promociones')
@Index(['tenantId', 'productoId'])
export class PromocionOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** `null` en los combos: son varios productos, y viven en la tabla de items. */
  @Column({ name: 'producto_id', type: 'uuid', nullable: true })
  productoId!: string | null;

  /** La categoría entera de una promo por cantidad ("cualquier lata, 3 por $3.000"). */
  @Column({ type: 'varchar', length: 100, nullable: true })
  categoria!: string | null;

  @Column({ type: 'varchar', length: 100 })
  nombre!: string;

  /** 'llevando', 'porcentaje' o 'combo'. */
  @Column({ type: 'varchar', length: 12 })
  tipo!: string;

  @Column({ type: 'integer', nullable: true })
  cantidad!: number | null;

  @Column({ type: 'integer', nullable: true })
  precio!: number | null;

  @Column({ type: 'integer', nullable: true })
  porcentaje!: number | null;

  /** Solo la fecha: una promo empieza y termina un día, no a una hora. */
  @Column({ type: 'date', nullable: true })
  desde!: string | null;

  @Column({ type: 'date', nullable: true })
  hasta!: string | null;

  @Column({ type: 'boolean', default: true })
  activa!: boolean;
}

/** Qué lleva un combo: "6 cervezas y 1 hielo". */
@Entity('catalogo_promocion_items')
@Index(['promocionId'])
export class ItemDePromocionOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'promocion_id', type: 'uuid' })
  promocionId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  @Column({ type: 'integer' })
  cantidad!: number;
}
