import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity({ name: 'recetas' })
@Index(['tenantId', 'platoId'])
export class RecetaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'plato_id', type: 'uuid' })
  platoId!: string;
}

@Entity({ name: 'recetas_insumos' })
@Index(['recetaId'])
export class InsumoDeRecetaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'receta_id', type: 'uuid' })
  recetaId!: string;

  @Column({ name: 'insumo_id', type: 'uuid' })
  insumoId!: string;

  /** `numeric` vuelve como string: hay que convertirlo al rehidratar. */
  @Column({ type: 'decimal', precision: 14, scale: 3 })
  cantidad!: string;

  /** En qué unidad está escrita la línea. `null` = la misma del insumo. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  unidad!: string | null;
}
