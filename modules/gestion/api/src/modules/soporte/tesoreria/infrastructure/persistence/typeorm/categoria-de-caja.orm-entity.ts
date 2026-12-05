import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `CategoriaDeCaja`. Tabla: `tesoreria_categorias_caja`. */
@Entity({ name: 'tesoreria_categorias_caja' })
@Index(['tenantId'])
export class CategoriaDeCajaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 60 })
  nombre!: string;

  /** Las del sistema (Mostrador, Caja chica, Reserva): no se eliminan. */
  @Column({ type: 'boolean', default: false })
  predefinida!: boolean;
}
