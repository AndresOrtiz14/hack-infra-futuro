import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Fila de línea de un documento de venta (comprobante, NC o ND). Tabla compartida
 * entre los 3 agregados (`documentoTipo` + `documentoId` identifican al dueño) en
 * vez de 3 tablas idénticas — refleja que `LineaVenta` ya es una entidad hija
 * compartida en el dominio (`documento-venta.ts`). No lleva FK físico a las 3
 * tablas posibles (Postgres no soporta FK polimórfico); la integridad la
 * garantiza el agregado (siempre se escribe/borra junto con su dueño, en la
 * misma transacción — ver el repositorio TypeORM).
 */
@Entity({ name: 'lineas_venta' })
@Index(['documentoId'])
export class LineaVentaOrmEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'documento_id', type: 'uuid' })
  documentoId!: string;

  @Column({ name: 'documento_tipo', type: 'varchar', length: 20 })
  documentoTipo!: 'comprobante' | 'nota_credito' | 'nota_debito';

  @Column({ name: 'producto_id', type: 'uuid', nullable: true })
  productoId!: string | null;

  @Column({ type: 'text' })
  descripcion!: string;

  @Column({ type: 'numeric', precision: 14, scale: 3 })
  cantidad!: string;

  @Column({ name: 'unidad_medida', type: 'varchar', length: 20 })
  unidadMedida!: string;

  @Column({ name: 'precio_unitario', type: 'integer' })
  precioUnitario!: number;

  /** Precio unitario FINAL (IVA incluido); null = línea en modo neto (legacy). */
  /** Rebaja en pesos BRUTOS sobre la línea completa. 0 = sin descuento. */
  @Column({ type: 'integer', default: 0 })
  descuento!: number;

  /**
   * La parte de `descuento` que es redondeo del precio (el six-pack que no
   * divide exacto por 6), no rebaja. 0 = todo el descuento es rebaja.
   */
  @Column({ type: 'integer', default: 0 })
  redondeo!: number;

  @Column({ name: 'precio_unitario_bruto', type: 'integer', nullable: true })
  precioUnitarioBruto!: number | null;

  /**
   * Lo que le costaba al negocio esta unidad el día que se vendió.
   *
   * NULL es "no se sabe": la línea anterior a que esto existiera, el producto
   * sin costo cargado, o el renglón libre. Distinto de cero, que sería
   * "regalado" y le mentiría al margen.
   */
  @Column({ name: 'costo_unitario', type: 'integer', nullable: true })
  costoUnitario!: number | null;

  @Column({ name: 'tasa_iva', type: 'varchar', length: 4 })
  tasaIva!: string;

  /** El renglón del casco: la garantía de un envase retornable, sin IVA. */
  @Column({ name: 'garantia_envase', type: 'boolean', default: false })
  garantiaEnvase!: boolean;
}
