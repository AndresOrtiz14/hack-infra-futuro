import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `SobreEnvio` (Track G2). El índice compuesto sirve la consulta
 * caliente del cron de veredictos: sobres 'enviado' del tenant con
 * `proxima_consulta_en` vencida.
 */
@Entity({ name: 'sobres_envio' })
@Index(['tenantId', 'estado', 'proximaConsultaEn'])
export class SobreEnvioOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'tipo_sobre', type: 'varchar', length: 10 })
  tipoSobre!: string;

  @Column({ name: 'rut_emisor', type: 'varchar', length: 20 })
  rutEmisor!: string;

  /** Null mientras el sobre es la constancia previa a la subida ('enviando') — migración 1785429000000. */
  @Column({ name: 'track_id', type: 'varchar', nullable: true })
  trackId!: string | null;

  @Column({ type: 'varchar', length: 20 })
  estado!: string;

  @Column({ name: 'cantidad_documentos', type: 'integer' })
  cantidadDocumentos!: number;

  @Column({ name: 'enviado_en', type: 'timestamptz' })
  enviadoEn!: Date;

  @Column({ name: 'intentos_consulta', type: 'integer', default: 0 })
  intentosConsulta!: number;

  @Column({ name: 'proxima_consulta_en', type: 'timestamptz' })
  proximaConsultaEn!: Date;

  @Column({ name: 'ultima_consulta_en', type: 'timestamptz', nullable: true })
  ultimaConsultaEn!: Date | null;

  @Column({ type: 'integer', nullable: true })
  aceptados!: number | null;

  @Column({ type: 'integer', nullable: true })
  rechazados!: number | null;

  @Column({ type: 'integer', nullable: true })
  reparos!: number | null;

  @Column({ type: 'text', nullable: true })
  glosa!: string | null;
}
