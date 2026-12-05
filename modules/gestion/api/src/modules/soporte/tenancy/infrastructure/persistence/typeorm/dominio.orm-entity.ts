import { Entity, Column, PrimaryColumn, ManyToOne, JoinColumn } from 'typeorm';
import { TenantOrmEntity } from './tenant.orm-entity';

@Entity('tenancy_dominios')
export class DominioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column()
  hostname!: string;

  @Column({ name: 'es_principal', default: false })
  esPrincipal!: boolean;

  @ManyToOne(() => TenantOrmEntity, (tenant) => tenant.dominios, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant!: TenantOrmEntity;
}
