import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'fiscal_folios_anulados' })
export class FolioAnuladoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /**
   * El ambiente del SII ('certificacion' o 'produccion'): son numeraciones
   * distintas, y el único es por (negocio, ambiente, tipo, folio). NULL en las
   * filas de antes cuyo ambiente no se pudo deducir (R1.8): los libros las
   * cuentan en los dos. Lo que se anota ahora siempre lo trae.
   */
  @Column({ type: 'varchar', length: 20, nullable: true })
  ambiente!: string | null;

  @Column({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  @Column({ type: 'integer' })
  folio!: number;

  /** El día chileno de la anulación: a ese RCOF pertenece. */
  @Column({ type: 'date' })
  dia!: string;

  @Column({ type: 'varchar', length: 200 })
  motivo!: string;

  @Column({ name: 'dte_id', type: 'uuid', nullable: true })
  dteId!: string | null;

  @Column({ name: 'anulado_en', type: 'timestamptz' })
  anuladoEn!: Date;
}
