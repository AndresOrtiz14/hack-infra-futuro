import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Un viaje a la feria, visto desde los cajones: los que dejó el puesto y los
 * vacíos que se le devolvieron.
 */
@Entity('compras_envases_proveedor')
@Index(['tenantId', 'proveedorId'])
export class MovimientoEnvaseProveedorTypeormEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid', { name: 'tenant_id' })
  tenantId!: string;

  @Column('uuid', { name: 'proveedor_id' })
  proveedorId!: string;

  @Column('date')
  fecha!: Date;

  @Column('int', { default: 0 })
  recibidos!: number;

  @Column('int', { default: 0 })
  devueltos!: number;

  @Column('text', { nullable: true })
  nota!: string | null;
}
