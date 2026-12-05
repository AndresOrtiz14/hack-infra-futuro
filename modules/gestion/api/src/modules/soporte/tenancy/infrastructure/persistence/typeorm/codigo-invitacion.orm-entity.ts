import { Entity, Column, Index, PrimaryColumn } from 'typeorm';

/**
 * Un código de invitación es de UN negocio (migración 1785710100000): se busca,
 * se canjea y se desactiva solo dentro del negocio de la sesión, y el texto es
 * único por negocio, no en toda la base.
 */
@Entity('tenancy_codigos_invitacion')
@Index('UQ_tenancy_codigos_invitacion_tenant_codigo', ['tenantId', 'codigo'], { unique: true })
export class CodigoInvitacionOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  /** Vacío solo en las filas de antes de la migración, que no ve nadie. */
  @Column({ name: 'tenant_id', type: 'uuid', nullable: true })
  tenantId!: string | null;

  @Column()
  codigo!: string;

  @Column({ name: 'usos_maximos' })
  usosMaximos!: number;

  @Column()
  usos!: number;

  @Column({ name: 'vence_el', type: 'timestamp', nullable: true })
  venceEl!: Date | null;

  @Column()
  activo!: boolean;
}
