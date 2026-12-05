import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'tesoreria_destino_por_medio' })
export class DestinoPorMedioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** El local. NULL = la configuración del negocio, sin local activo. */
  @Column({ name: 'sucursal_id', type: 'uuid', nullable: true })
  sucursalId!: string | null;

  @Column({ name: 'medio_pago', type: 'varchar', length: 20 })
  medioPago!: string;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId!: string;

  @Column({ name: 'actualizado_en', type: 'timestamptz', default: () => 'now()' })
  actualizadoEn!: Date;
}
