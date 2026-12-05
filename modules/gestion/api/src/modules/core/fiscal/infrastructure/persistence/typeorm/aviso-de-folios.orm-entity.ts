import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `AvisoDeFolios`: lo ya avisado sobre los folios de un tipo de
 * documento (migración 1785580000000). Una por tipo por negocio, y aparte de
 * `cafs` a propósito: este proceso no escribe nunca la tabla del contador.
 */
@Entity({ name: 'fiscal_avisos_de_folios' })
@Index('UQ_fiscal_avisos_de_folios_tipo', ['tenantId', 'tipoDte'], { unique: true })
export class AvisoDeFoliosOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  /** 7 o 2: el último nivel avisado. */
  @Column({ name: 'nivel_avisado', type: 'integer', nullable: true })
  nivelAvisado!: number | null;

  /** Los ids de los CAF que formaban el juego cuando se avisó. */
  @Column({ name: 'cafs_avisados', type: 'jsonb', default: '[]' })
  cafsAvisados!: string[];

  @Column({ name: 'avisado_en', type: 'timestamptz' })
  avisadoEn!: Date;
}
