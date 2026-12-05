import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';

@Entity('compras_proveedores')
@Unique(['tenantId', 'rut'])
export class ProveedorTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'tenant_id' })
  tenantId!: string;

  @Column('varchar', { length: 255 })
  nombre!: string;

  @Column('varchar', { length: 12, nullable: true })
  rut!: string | null;

  @Column('varchar', { length: 50, nullable: true })
  telefono!: string | null;

  @Column('varchar', { length: 255, nullable: true })
  email!: string | null;

  @Column('text', { nullable: true })
  notas!: string | null;

  @Column('boolean', { default: true })
  activo!: boolean;
}
