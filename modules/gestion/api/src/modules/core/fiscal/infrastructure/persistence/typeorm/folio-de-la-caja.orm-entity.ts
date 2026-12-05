import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * UN FOLIO APARTADO POR UNA CAJA INSTALADA, una fila por folio (migración
 * 1787500000000). El bloque que se apartó junto comparte `reserva_id`.
 *
 * Una fila por folio y no una por bloque con `desde`/`hasta` es a propósito:
 * así los dos índices únicos de abajo dicen, sin trigger ni extensión, las dos
 * cosas que no pueden pasar nunca. Un folio no está en dos bloques (los
 * bloques no se pisan), y una venta no lleva dos folios. Que un folio quede en
 * una sola venta sale solo: la fila tiene un único `venta_id`, y se llena con
 * un UPDATE que exige que estuviera vacío.
 *
 * El bloque más grande son 200 filas, así que el tamaño no pesa.
 */
@Entity({ name: 'fiscal_folios_de_la_caja' })
@Index('UQ_folio_de_la_caja_una_vez', ['tenantId', 'tipoDte', 'ambiente', 'folio'], {
  unique: true,
})
@Index('UQ_venta_con_un_folio_de_la_caja', ['tenantId', 'ventaId'], {
  unique: true,
  where: '"venta_id" IS NOT NULL',
})
@Index('IDX_folios_de_la_caja_dispositivo', ['tenantId', 'dispositivoId'])
export class FolioDeLaCajaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /** El bloque: todos los folios que se apartaron en el mismo pedido. */
  @Column({ name: 'reserva_id', type: 'uuid' })
  reservaId!: string;

  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'dispositivo_id', type: 'uuid' })
  dispositivoId!: string;

  @Column({ name: 'tipo_dte', type: 'integer' })
  tipoDte!: number;

  @Column({ type: 'varchar', length: 20 })
  ambiente!: string;

  @Column({ name: 'caf_id', type: 'uuid' })
  cafId!: string;

  @Column({ type: 'integer' })
  folio!: number;

  /** La que mandó la caja al pedir el bloque: el reintento devuelve el mismo bloque. */
  @Column({ name: 'clave_idempotencia', type: 'varchar', length: 100, nullable: true })
  claveIdempotencia!: string | null;

  @Column({ name: 'creada_en', type: 'timestamptz' })
  creadaEn!: Date;

  /** La venta que salió con este folio impreso. Null mientras la caja no lo use. */
  @Column({ name: 'venta_id', type: 'uuid', nullable: true })
  ventaId!: string | null;

  @Column({ name: 'usado_en', type: 'timestamptz', nullable: true })
  usadoEn!: Date | null;

  /**
   * Cuándo se anuló sin usar, porque la caja se dio por perdida (migración
   * 1787600000000). Null mientras siga valiendo. Un folio anulado no vuelve a
   * valer: ninguna venta lo puede tomar.
   */
  @Column({ name: 'anulado_en', type: 'timestamptz', nullable: true })
  anuladoEn!: Date | null;
}
