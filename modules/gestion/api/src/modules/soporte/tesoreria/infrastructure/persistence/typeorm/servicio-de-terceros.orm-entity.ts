import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity({ name: 'tesoreria_servicios_terceros' })
@Index(['tenantId'])
export class ServicioDeTercerosOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 80 })
  nombre!: string;

  /** 'porcentaje' o 'fijo'. */
  @Column({ name: 'tipo_comision', type: 'varchar', length: 12 })
  tipoComision!: string;

  /** `numeric` porque un porcentaje puede tener decimales (3,5%). */
  @Column({ type: 'numeric', precision: 10, scale: 2 })
  valor!: string;

  @Column({ type: 'boolean', default: true })
  activo!: boolean;
}

/**
 * Cada recarga o pago de cuenta.
 *
 * Va por LOCAL igual que la caja: la plata está en un cajón concreto y hay que
 * rendirla desde ahí.
 */
@Entity({ name: 'tesoreria_operaciones_servicio' })
@Index(['tenantId', 'sucursalId', 'fecha'])
export class OperacionDeServicioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'servicio_id', type: 'uuid' })
  servicioId!: string;

  /** Congelado: el nombre del servicio puede cambiar después. */
  @Column({ name: 'nombre_servicio', type: 'varchar', length: 80 })
  nombreServicio!: string;

  @Column({ type: 'integer' })
  recibido!: number;

  @Column({ type: 'integer' })
  comision!: number;

  @Column({ type: 'varchar', length: 60, nullable: true })
  referencia!: string | null;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId!: string;

  @Column({ name: 'medio_pago', type: 'varchar', length: 20 })
  medioPago!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  /** Cuándo se anuló por estar mal anotada. `null` = vigente. */
  @Column({ name: 'anulada_en', type: 'timestamptz', nullable: true })
  anuladaEn!: Date | null;

  @Column({ name: 'motivo_anulacion', type: 'varchar', length: 200, nullable: true })
  motivoAnulacion!: string | null;
}

/**
 * "Le pagué a la compañía": lo que se rindió de lo cobrado por un servicio.
 * Va por local, igual que las operaciones: se rinde desde un cajón concreto.
 */
@Entity({ name: 'tesoreria_servicios_rendiciones' })
@Index(['tenantId', 'sucursalId', 'servicioId'])
export class RendicionDeServicioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'servicio_id', type: 'uuid' })
  servicioId!: string;

  @Column({ type: 'integer' })
  monto!: number;

  @Column({ name: 'cuenta_id', type: 'uuid' })
  cuentaId!: string;

  @Column({ name: 'medio_pago', type: 'varchar', length: 20 })
  medioPago!: string;

  @Column({ type: 'timestamptz' })
  fecha!: Date;
}
