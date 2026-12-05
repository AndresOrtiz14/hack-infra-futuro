import { Entity, Column, PrimaryColumn, Index } from 'typeorm';

@Entity('tenancy_sucursales')
@Index(['tenantId'])
export class SucursalOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 150 })
  nombre!: string;

  /** Código de sucursal del SII. Los folios y el CAF NO son por local: son del RUT. */
  @Column({ name: 'codigo_sii', type: 'varchar', length: 20, nullable: true })
  codigoSii!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  direccion!: string | null;

  /** Va con la dirección en los documentos que salen del local. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  comuna!: string | null;

  /** Exactamente una por tenant. Es donde quedó parado todo lo anterior a las sucursales. */
  @Column({ name: 'es_casa_matriz', type: 'boolean', default: false })
  esCasaMatriz!: boolean;

  @Column({ type: 'boolean', default: true })
  activa!: boolean;

  /** C5: "HH:MM" hora chilena; null = sin recordatorio de cierre. */
  @Column({ name: 'hora_de_cierre', type: 'varchar', length: 5, nullable: true })
  horaDeCierre!: string | null;
}
