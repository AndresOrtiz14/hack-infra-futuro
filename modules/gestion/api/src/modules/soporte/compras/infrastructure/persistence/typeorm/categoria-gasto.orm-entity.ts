import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

@Entity('compras_categorias_gasto')
@Unique(['tenantId', 'nombre'])
export class CategoriaGastoTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'tenant_id' })
  tenantId!: string;

  @Column('varchar', { length: 255 })
  nombre!: string;

  @Column('boolean', { default: true })
  activa!: boolean;
}
