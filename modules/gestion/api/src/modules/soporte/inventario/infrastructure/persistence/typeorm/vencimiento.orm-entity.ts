import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Hasta cuándo dura lo que llegó, por local.
 *
 * Va por LOCAL igual que el stock: al que se le vence es al local que lo tiene
 * en la heladera, y avisarle al otro no le sirve a ninguno de los dos.
 */
@Entity({ name: 'inventario_vencimientos' })
@Index(['tenantId', 'sucursalId', 'estado'])
export class VencimientoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  /** `numeric` para aguantar los kilos: vuelve como string del driver. */
  @Column({ type: 'numeric', precision: 14, scale: 3 })
  cantidad!: string;

  /** Solo la fecha: un envase dice el día, no la hora. */
  @Column({ type: 'date' })
  fecha!: string;

  @Column({ type: 'varchar', length: 15, default: 'vigente' })
  estado!: string;

  @Column({ name: 'anotado_en', type: 'timestamptz' })
  anotadoEn!: Date;

  @Column({ name: 'cerrado_en', type: 'timestamptz', nullable: true })
  cerradoEn!: Date | null;
}
