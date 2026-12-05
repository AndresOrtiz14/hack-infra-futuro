import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * El índice único también vive acá, y no solo en la migración: si no, el
 * próximo `migration:generate` propone borrarlo y alguien lo acepta sin mirar.
 */
@Index('UQ_dte_recibido_por_emisor', ['tenantId', 'tipoDte', 'folio', 'rutEmisor'], { unique: true })
@Entity({ name: 'fiscal_dte_recibidos' })
export class DteRecibidoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  @Column({ type: 'integer' })
  folio!: number;

  @Column({ name: 'rut_emisor', type: 'varchar', length: 12 })
  rutEmisor!: string;

  @Column({ name: 'razon_social_emisor', type: 'varchar', length: 100, nullable: true })
  razonSocialEmisor!: string | null;

  @Column({ name: 'rut_receptor', type: 'varchar', length: 12 })
  rutReceptor!: string;

  /** En pesos, como todo lo del SII. */
  @Column({ name: 'monto_total', type: 'bigint' })
  montoTotal!: string;

  /** Columna `date`: el día de emisión, sin hora ni zona. */
  @Column({ name: 'fecha_emision', type: 'date' })
  fechaEmision!: string;

  @Column({ name: 'envio_id', type: 'varchar', length: 100 })
  envioId!: string;

  @Column({ name: 'nombre_archivo', type: 'varchar', length: 150 })
  nombreArchivo!: string;

  @Column({ type: 'text' })
  xml!: string;

  /** El código del SII: 0 recibido, 1 firma, 2 y 3 RUT, 4 repetido, 99 otros. */
  @Column({ name: 'estado_recepcion', type: 'smallint' })
  estadoRecepcion!: number;

  @Column({ name: 'recibido_en', type: 'timestamptz' })
  recibidoEn!: Date;

  @Column({ name: 'respondido_en', type: 'timestamptz', nullable: true })
  respondidoEn!: Date | null;

  @Column({ name: 'correo_remitente', type: 'varchar', length: 254, nullable: true })
  correoRemitente!: string | null;

  @Column({ name: 'codigo_envio', type: 'bigint', nullable: true })
  codigoEnvio!: string | null;

  /** 'aceptado' o 'reclamado'; null mientras el administrador no decide (F5.6). */
  @Column({ name: 'decision_comercial', type: 'varchar', length: 10, nullable: true })
  decisionComercial!: string | null;

  @Column({ name: 'motivo_decision', type: 'varchar', length: 256, nullable: true })
  motivoDecision!: string | null;

  @Column({ name: 'decidido_en', type: 'timestamptz', nullable: true })
  decididoEn!: Date | null;
}
