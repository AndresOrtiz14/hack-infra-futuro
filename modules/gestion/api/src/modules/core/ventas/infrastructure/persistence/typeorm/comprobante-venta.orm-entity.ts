import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila ORM de `ComprobanteVenta`. El `receptor` congelado se guarda como jsonb
 * (es una foto inmutable de VOs anidados — normalizarlo en columnas no aporta
 * nada que se vaya a consultar por separado). Las líneas viven en
 * `lineas_venta` (ver `linea-venta.orm-entity.ts`), cargadas/guardadas aparte
 * por el repositorio, no vía relación de TypeORM (así el mapper controla el
 * ciclo de vida exacto que exige el dominio: `desdePersistencia` nunca dispara
 * eventos ni valida transiciones).
 */
@Entity({ name: 'comprobantes_venta' })
@Index(['tenantId'])
// El correlativo es único por tenant y tipo de documento — el MISMO alcance
// que el advisory lock que lo reparte (boletas y facturas llevan secuencias
// separadas, RN-08). P7, migración 1785425000000.
@Index(['tenantId', 'tipoDocumento', 'correlativo'], { unique: true, where: '"correlativo" IS NOT NULL' })
export class ComprobanteVentaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string;

  /**
   * El local donde se hizo la venta. Obligatorio: una venta ocurre siempre en
   * un local concreto (ver `1784650000000-VentasPorSucursal`).
   */
  @Column({ name: 'sucursal_id', type: 'uuid' })
  sucursalId!: string;

  @Column({ name: 'tipo_documento', type: 'varchar', length: 10 })
  tipoDocumento!: string;

  /**
   * Quién la hizo. Nullable a propósito: los procesos automáticos (crons,
   * handlers del outbox) no corren dentro de un request y no tienen usuario, y
   * las ventas anteriores a esta columna tampoco.
   */
  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId?: string | null;

  @Column({ name: 'cliente_id', type: 'uuid' })
  clienteId!: string;

  /**
   * La guía de despacho que esta venta factura. Null en la venta de mostrador.
   * El handler de inventario lo mira para NO descontar el stock dos veces: la
   * mercadería ya salió al emitirse la guía.
   */
  @Column({ name: 'remito_origen_id', type: 'uuid', nullable: true })
  remitoOrigenId?: string | null;

  /**
   * Con qué intento de cobro se creó esta venta.
   *
   * Dato de la SOLICITUD, no del negocio: no vive en el agregado. Lo pone el
   * punto de venta para que un reintento (wifi que se cae, cajero que aprieta
   * Cobrar de nuevo) no cree una segunda venta con los mismos productos. Un
   * índice único parcial lo hace cumplir; nullable porque las ventas creadas
   * por otras vías no lo llevan.
   */
  @Column({ name: 'clave_idempotencia', type: 'varchar', length: 100, nullable: true })
  claveIdempotencia?: string | null;

  @Column({ type: 'timestamptz' })
  fecha!: Date;

  @Column({ type: 'varchar', length: 15 })
  estado!: string;

  @Column({ type: 'integer', nullable: true })
  correlativo!: number | null;

  @Column({ type: 'integer', nullable: true })
  folio!: number | null;

  @Column({ name: 'forma_pago', type: 'varchar', length: 15 })
  formaPago!: string;

  @Column({ type: 'jsonb', nullable: true })
  receptor!: Record<string, unknown> | null;

  /**
   * Cuántas veces se volvió a mandar al SII sin corregir nada (migración
   * 1785920100000). Pone el tope de dos de la decisión del 18-10.
   */
  @Column({ name: 'reenvios_sin_cambios', type: 'smallint', default: 0 })
  reenviosSinCambios?: number;
}
