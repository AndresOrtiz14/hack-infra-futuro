import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Un pago del plan de un negocio. Ver la migración
 * `1785560000000-PagadoHastaYRegistroDePagos`: el índice único sobre
 * (proveedor, referencia externa) es lo que hace idempotente el registro.
 */
@Entity('tenancy_pagos_del_plan')
export class PagoDelPlanOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'varchar', length: 20 })
  proveedor!: string;

  @Column({ name: 'referencia_externa', type: 'varchar', length: 200 })
  referenciaExterna!: string;

  @Column({ type: 'varchar', length: 10 })
  plan!: string;

  @Column({ type: 'integer' })
  monto!: number;

  @Column({ name: 'periodo_desde', type: 'timestamptz' })
  periodoDesde!: Date;

  @Column({ name: 'periodo_hasta', type: 'timestamptz' })
  periodoHasta!: Date;

  @Column({ type: 'varchar', length: 20, default: 'aprobado' })
  estado!: string;

  @Column({ name: 'registrado_por', type: 'uuid', nullable: true })
  registradoPor!: string | null;

  @Column({ type: 'text', nullable: true })
  nota!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'plan' })
  concepto!: string;

  @Column({ name: 'pagado_el', type: 'timestamptz' })
  pagadoEl!: Date;

  @CreateDateColumn({ name: 'creado_el', type: 'timestamptz' })
  creadoEl!: Date;
}
