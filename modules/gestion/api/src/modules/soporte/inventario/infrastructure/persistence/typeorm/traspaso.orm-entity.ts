import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `Traspaso`. El número es correlativo POR NEGOCIO (índice único):
 * es el "N°" de la guía interna que viaja con la mercadería. La clave de
 * idempotencia es única cuando viene: el doble toque de "Guardar" no arma dos.
 */
@Entity({ name: 'inventario_traspasos' })
@Index('UQ_inventario_traspasos_numero', ['tenantId', 'numero'], { unique: true })
@Index('UQ_inventario_traspasos_clave', ['tenantId', 'claveIdempotencia'], { unique: true, where: '"clave_idempotencia" IS NOT NULL' })
@Index('IDX_inventario_traspasos_estado', ['tenantId', 'estado'])
export class TraspasoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ type: 'integer' })
  numero!: number;

  @Column({ name: 'origen_id', type: 'uuid' })
  origenId!: string;

  @Column({ name: 'destino_id', type: 'uuid' })
  destinoId!: string;

  @Column({ type: 'varchar', length: 30 })
  estado!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  nota!: string | null;

  @Column({ name: 'creado_por', type: 'uuid', nullable: true })
  creadoPor!: string | null;

  @Column({ name: 'creado_el', type: 'timestamptz' })
  creadoEl!: Date;

  @Column({ name: 'enviado_por', type: 'uuid', nullable: true })
  enviadoPor!: string | null;

  @Column({ name: 'enviado_el', type: 'timestamptz', nullable: true })
  enviadoEl!: Date | null;

  @Column({ name: 'recibido_por', type: 'uuid', nullable: true })
  recibidoPor!: string | null;

  @Column({ name: 'recibido_el', type: 'timestamptz', nullable: true })
  recibidoEl!: Date | null;

  @Column({ name: 'anulado_por', type: 'uuid', nullable: true })
  anuladoPor!: string | null;

  @Column({ name: 'anulado_el', type: 'timestamptz', nullable: true })
  anuladoEl!: Date | null;

  @Column({ name: 'clave_idempotencia', type: 'varchar', length: 100, nullable: true })
  claveIdempotencia!: string | null;

  /** La guía electrónica al SII, cuando el punto 5 la emita. Hoy siempre vacío. */
  @Column({ name: 'guia_dte_id', type: 'uuid', nullable: true })
  guiaDteId!: string | null;
}

/** Una línea del traspaso. Las cantidades son `numeric` (kilos) y llegan como texto. */
@Entity({ name: 'inventario_traspasos_lineas' })
@Index('UQ_inventario_traspasos_lineas_numero', ['traspasoId', 'numeroLinea'], { unique: true })
export class LineaTraspasoOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'traspaso_id', type: 'uuid' })
  traspasoId!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  @Column({ name: 'numero_linea', type: 'integer' })
  numeroLinea!: number;

  @Column({ name: 'producto_id', type: 'uuid' })
  productoId!: string;

  @Column({ type: 'varchar', length: 255 })
  descripcion!: string;

  @Column({ type: 'varchar', length: 30 })
  unidad!: string;

  @Column({ type: 'numeric', precision: 14, scale: 3 })
  enviada!: string;

  @Column({ type: 'numeric', precision: 14, scale: 3, nullable: true })
  recibida!: string | null;

  @Column({ name: 'costo_unitario', type: 'integer', nullable: true })
  costoUnitario!: number | null;
}
