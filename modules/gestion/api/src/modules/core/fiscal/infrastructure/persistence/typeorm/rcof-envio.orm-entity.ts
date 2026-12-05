import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'fiscal_rcof_envios' })
export class RcofEnvioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** Columna `date`: el día chileno reportado, sin hora ni zona. */
  @Column({ type: 'date' })
  dia!: string;

  @Column({ type: 'integer' })
  secuencia!: number;

  /** Null mientras la fila es la reserva previa a la subida ('enviando') — migración 1785428000000. */
  @Column({ name: 'track_id', type: 'varchar', length: 30, nullable: true })
  trackId!: string | null;

  @Column({ type: 'text' })
  xml!: string;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ type: 'text', nullable: true })
  glosa!: string | null;

  @Column({ name: 'enviado_en', type: 'timestamptz' })
  enviadoEn!: Date;

  @Column({ name: 'resuelto_en', type: 'timestamptz', nullable: true })
  resueltoEn!: Date | null;
}
