import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Fila ORM de `NotaDebito`. Ver `comprobante-venta.orm-entity.ts` para las convenciones. */
@Entity({ name: 'notas_debito' })
@Index(['tenantId'])
@Index(['comprobanteId'])
// Correlativo único por tenant a secas: el advisory lock de la ND es
// tenant-wide, igual que el de la NC. P7, migración 1785425000000.
@Index(['tenantId', 'correlativo'], { unique: true, where: '"correlativo" IS NOT NULL' })
export class NotaDebitoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /**
   * El local donde se emitió la nota. Puede ser distinto al del documento original.
   *
   * Obligatoria y fija desde la migración `1785800000000`: se decide al crear el
   * borrador y no cambia más, ni al emitirla ni cuando el SII la acepta.
   */
  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'comprobante_id', type: 'uuid' })
  comprobanteId!: string;

  @Column({ type: 'text' })
  motivo!: string;

  @Column({ name: 'cod_ref', type: 'integer' })
  codRef!: number;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ type: 'integer', nullable: true })
  correlativo!: number | null;

  @Column({ type: 'integer', nullable: true })
  folio!: number | null;
}
